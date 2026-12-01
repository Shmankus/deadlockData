import numpy as np
from vtkmodules.vtkInteractionStyle import vtkInteractorStyleUser
import time

FLY_SPEED = 2500  # game units per second (the map is ~21500 across); scroll changes it
FIELD_OF_VIEW = 75        # vertical, in degrees (~95 horizontal); "-" / "=" change it live
FAST_MULTIPLIER = 4       # while Shift is held
LOOK_SENSITIVITY = 0.2    # degrees of turn per pixel of mouse drag

START_POS = (0, -8000, 16000)   # above Hidden King's side, looking towards Archmother's base
START_TARGET = (0, 400, 0)


# key -> (forward, right, up)
MOVE_KEYS = {
    "w": (1, 0, 0), "s": (-1, 0, 0),
    "d": (0, 1, 0), "a": (0, -1, 0),
    "space": (0, 0, 1), "c": (0, 0, -1), "control_l": (0, 0, -1), "control_r": (0, 0, -1),
}


def _look_angles(pos, target) -> tuple[float, float]:
    """(yaw, pitch) in degrees for a camera at pos looking at target."""
    d = np.subtract(target, pos, dtype=float)
    d /= np.linalg.norm(d)
    return float(np.degrees(np.arctan2(d[1], d[0]))), float(np.degrees(np.arcsin(d[2])))


def _look_direction(yaw: float, pitch: float) -> np.ndarray:
    y, p = np.radians(yaw), np.radians(pitch)
    return np.array([np.cos(p) * np.cos(y), np.cos(p) * np.sin(y), np.sin(p)])

class FlyControls:
    """Game-style free camera: WASD to fly where you're looking, drag the mouse to look.

    Replaces VTK's default rotate-around-a-point controls (and its built-in keys,
    e.g. "w" switches to wireframe) with our own handlers.
    """

    def __init__(self, plotter: pv.Plotter, on_click, on_key, on_speed_change):
        self.pl = plotter
        self.iren = plotter.iren.interactor
        self.on_click, self.on_key, self.on_speed_change = on_click, on_key, on_speed_change
        self.speed = FLY_SPEED
        self.held: set[str] = set()
        self.drag_from = None
        self.drag_button = None
        self.dragged = 0
        self.last_tick = None
        self.timer = None

        # Let the near clipping plane get close, so walls don't vanish when you fly up to them
        plotter.renderer.SetNearClippingPlaneTolerance(0.0005)
        plotter.camera_set = True  # stop pyvista resetting the camera when the window opens
        plotter.camera.SetViewAngle(FIELD_OF_VIEW)
        self.reset()

        plotter.iren.clear_key_event_callbacks()  # drop pyvista's shortcuts (v, b, Up, ...)
        style = vtkInteractorStyleUser()
        for event, handler in [
            ("LeftButtonPressEvent", lambda *_: self._press("left")),
            ("LeftButtonReleaseEvent", lambda *_: self._release()),
            ("RightButtonPressEvent", lambda *_: self._press("right")),
            ("RightButtonReleaseEvent", lambda *_: self._release()),
            ("MouseMoveEvent", self._mouse_move),
            ("MouseWheelForwardEvent", lambda *_: self._scale_speed(1.25)),
            ("MouseWheelBackwardEvent", lambda *_: self._scale_speed(0.8)),
            ("KeyPressEvent", self._key_press),
            ("KeyReleaseEvent", self._key_release),
            ("CharEvent", lambda *_: None),            # swallow VTK's built-in key actions
            ("LeaveEvent", lambda *_: self.held.clear()),  # don't keep flying if focus is lost
            ("TimerEvent", self._tick),
        ]:
            style.AddObserver(event, handler)
        plotter.iren.style = style

    # -- camera -------------------------------------------------------------

    def reset(self):
        self.pos = np.array(START_POS, dtype=float)
        self.yaw, self.pitch = _look_angles(START_POS, START_TARGET)
        self._apply()

    def _apply(self):
        cam = self.pl.camera
        cam.SetPosition(*self.pos)
        cam.SetFocalPoint(*(self.pos + 1000 * _look_direction(self.yaw, self.pitch)))
        cam.SetViewUp(0, 0, 1)
        self.pl.renderer.ResetCameraClippingRange()
        self.pl.render()

    def _scale_speed(self, factor: float):
        self.speed = float(np.clip(self.speed * factor, 100, 40000))
        self.on_speed_change()

    # -- movement (runs ~60 times a second while the window is open) -------

    def _tick(self, *_):
        now = time.perf_counter()
        dt = min(now - (self.last_tick or now), 0.1)
        self.last_tick = now

        move = np.zeros(3)
        for key in self.held:
            move += MOVE_KEYS.get(key, (0, 0, 0))
        if not move.any():
            return

        forward = _look_direction(self.yaw, self.pitch)
        right = np.cross(forward, (0, 0, 1))
        right /= np.linalg.norm(right)
        step = move[0] * forward + move[1] * right + move[2] * np.array([0, 0, 1.0])
        step /= np.linalg.norm(step)

        fast = FAST_MULTIPLIER if any(k.startswith("shift") for k in self.held) else 1
        self.pos += step * self.speed * fast * dt
        self._apply()

    # -- keyboard -----------------------------------------------------------

    def _key_press(self, *_):
        key = self.iren.GetKeySym().lower()
        if key in ("q", "escape"):
            self.iren.TerminateApp()
        elif key == "r":
            self.reset()
        elif key in MOVE_KEYS or key.startswith("shift"):
            self.held.add(key)
            if self.timer is None:  # the interactor is guaranteed to be running by now
                self.timer = self.iren.CreateRepeatingTimer(15)
        else:
            self.on_key(key)

    def _key_release(self, *_):
        self.held.discard(self.iren.GetKeySym().lower())

    # -- mouse --------------------------------------------------------------

    def _press(self, button: str):
        self.drag_from = self.iren.GetEventPosition()
        self.drag_button = button
        self.dragged = 0

    def _mouse_move(self, *_):
        if self.drag_from is None:
            return
        x, y = self.iren.GetEventPosition()
        dx, dy = x - self.drag_from[0], y - self.drag_from[1]
        self.drag_from = (x, y)
        self.dragged += abs(dx) + abs(dy)
        self.yaw -= dx * LOOK_SENSITIVITY
        self.pitch = float(np.clip(self.pitch + dy * LOOK_SENSITIVITY, -89, 89))
        self._apply()

    def _release(self):
        # A left click that barely moved is a click, not a look-around drag
        if self.drag_button == "left" and self.dragged < 5:
            self.on_click(*self.iren.GetEventPosition())
        self.drag_from = self.drag_button = None
