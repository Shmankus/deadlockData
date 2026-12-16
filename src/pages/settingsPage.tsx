import { type AppSettings } from "../hooks/useSettings"
import { useDatabaseInfo } from "../hooks/useDatabaseInfo";
import { bytesToMb } from "../utils/formatting"
import { useState } from "react"
export function Settings({ settings, setSettings }: { settings: AppSettings, setSettings: React.Dispatch<React.SetStateAction<AppSettings>> }) {

  const databaseInfo = useDatabaseInfo();

  const [tempSettings, setTempSettings] = useState<AppSettings>(settings);


  const [saveButtonText, setSaveButtonText] = useState("Save Settings");



  function saveSettings() {

    setSettings(tempSettings);

    const now = new Date();


    setSaveButtonText(`Saved on ` + now.toLocaleTimeString())

  }


  return (
    <div className="flex flex-col w-full">
      <div className="font-medium text-2xl">Settings Page</div>
      <div>Setting values here will save to local browser storage, so they will be saved even if you refresh the page</div>



      <div className="flex flex-col gap-2 w-1/4 mx-auto">
        {Object.entries(tempSettings).map(([key, value]) => (
          <div key={key} className="flex justify-between p-3 border rounded">
            <span className="font-medium capitalize">{key}</span>
            <input
              className=""
              id={key}
              type="text"
              value={String(value)}
              onChange={(e) => {
                setTempSettings((prev) => ({
                  ...prev,
                  [key]: e.target.value,
                }));
              }}
              placeholder="Enter Deadlock ID..."
            />
            <span>{String(value)}</span>
          </div>
        ))}


        <input
          className="mt-4"
          type="button"
          value={saveButtonText}
          onClick={saveSettings}
        />

      </div>

      <div className="font-medium text-2xl">Database Info</div>
      <div className="flex flex-col gap-2 w-1/4 mx-auto">

        <div className="flex justify-between p-3 border rounded">
          <span className="font-medium capitalize"> Size in MB</span>
          <span>{bytesToMb(databaseInfo.size)}</span>
        </div>

        <div className="flex justify-between p-3 border rounded">
          <span className="font-medium capitalize"> Total Matches</span>
          <span>{databaseInfo.rowsNoReplays + databaseInfo.rowsWithReplays}</span>
        </div>

        <div className="flex justify-between p-3 border rounded">
          <span className="font-medium capitalize"> Total Replays</span>
          <span>{databaseInfo.rowsWithReplays}</span>
        </div>

        <div className="flex justify-between p-3 border rounded">
          <span className="font-medium capitalize"> Non-Replay Matches</span>
          <span>{databaseInfo.rowsNoReplays}</span>
        </div>


        <div className="font-medium text-2xl">Database Work</div>

        <input
          className="mt-4"
          type="button"
          value={"Update Database"}
          onClick={()=> {console.log("Pressed update database Button")}}
        />
        
        <input
          className="mt-4"
          type="button"
          value={"Update Database"}
          onClick={()=> {console.log("Pressed update database Button")}}
        />



      </div>



    </div>
  );
}