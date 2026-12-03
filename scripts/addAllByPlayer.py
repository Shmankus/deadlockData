import http.client
import json
from tqdm import tqdm
from addMatch import add_match_to_duckdb
import sys


if len(sys.argv) == 2:
    deadlock_id = sys.argv[1]
    conn = http.client.HTTPSConnection("api.deadlock-api.com")
    conn.request("GET", f"/v1/players/{deadlock_id}/match-history")
    response = conn.getresponse()
    stringResponse = response.read().decode()
    data = json.loads(stringResponse)
    key = "match_id"
    values = [item[key] for item in data if key in item]
    print(values)
    conn.close()


    added, skipped, failed = [], [], []
    for game in tqdm(values, desc="Processing Games", unit="file"):
        try:
            # True: added (or re-saved with its replay); False: already there, nothing to do
            if add_match_to_duckdb(game):
                added.append(game)
            else:
                skipped.append(game)
        except Exception as e:
            failed.append(game)
            print("Error with match " + str(game) + " | Error: " + str(e))

    print(f"\nDone: {len(added)} added or updated, {len(skipped)} already in the database, "
          f"{len(failed)} failed.")
    if added:
        print("Added or updated:", added)
    if failed:
        print("Failed (run again to retry):", failed)
else:
    print("Error: Please provide exactly 1 argument.")
    sys.exit(1)




    

  


