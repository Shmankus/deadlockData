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


    for game in tqdm(values, desc="Processing Games", unit="file"):
        try:
            add_match_to_duckdb(game)
        except Exception as e:
            print("Error with match " + str(game) + "| Error Code: " + str(e))
        finally: 
            print("Matches added correctly")
else:
    print("Error: Please provide exactly 1 argument.")
    sys.exit(1)




    

  


