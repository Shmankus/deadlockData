export interface PlayerRow {
  tick: number;
  account_id: number;
  x: number;
  y: number;
  z: number;
  team: number;
  name: string;
  player_name: string;

  hero_id: number,
  // extras
  kills: number;
  deaths: number;
  assists: number;
  hero_damage: number;
  objective_damage: number;
  denies: number;
  souls: number;

  has_rejuvenator: boolean;
  gold_net_worth: number;

}

export interface TrooperRow {
  tick: number;
  entity_id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  trooper_type: string;
  team_num: number;
  has_rejuvenator: boolean;
}

export interface BossRow {
  tick: number;
  entity_id: number;
  lane: number;
  x: number;
  y: number;
  z: number;
  health: number;
  max_health: number;
  objective_type: string;
  team_num: number;
}
