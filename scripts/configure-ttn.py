#!/usr/bin/env python3
"""Configure le préfixe TTN d'un runtime médecin neuf, sans aucune clé API."""
import argparse
import json
import re
from pathlib import Path

PLACEHOLDER="v3/your-application-id@ttn"
def configure(runtime, application, tenant, devices, enable=False):
    if not all(re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}[a-z0-9]",v) for v in [application,tenant,*devices]):
        raise ValueError("Identifiants TTN invalides (minuscules, chiffres, tirets).")
    if any(v.startswith("holter-test-demo-") for v in devices):
        raise ValueError("Les Holters simulés ne doivent pas être activés sur TTN.")
    opts=runtime/"lorapulse/holter-config-options.json"
    flow=runtime/"flows.json"
    options=json.loads(opts.read_text())
    old=options["topicPrefix"]
    prefix=f"v3/{application}@{tenant}"
    nodes=json.loads(flow.read_text())
    broker=[n for n in nodes if n["type"]=="mqtt-broker"]
    if len(broker)!=1 or broker[0].get("port") not in ("8883",8883) or not broker[0].get("usetls"):
        raise ValueError("Broker inattendu : TLS sur 8883 requis.")
    for n in nodes:
        if n["type"] in ("mqtt in","mqtt out"):
            if n.get("topic",""):
                if not n["topic"].startswith(old+"/"):
                    raise ValueError("Topic MQTT inattendu : aucune modification.")
                n["topic"]=prefix+n["topic"][len(old):]
            n["d"]=not enable
    broker[0]["autoConnect"]=enable
    options.update(topicPrefix=prefix,realDevices=sorted(set(devices)))
    # Préparer les deux contenus avant toute écriture.
    for path, obj in ((opts,options),(flow,nodes)):
        temp=path.with_suffix(".tmp")
        temp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n")
        temp.chmod(0o600)
        temp.replace(path)
    print("Topics TTN et liste des appareils configurables enregistrés.")
    print("MQTT actif." if enable else "MQTT reste désactivé : ajouter les credentials dans l'éditeur et activer les nœuds.")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--runtime",type=Path,default=Path.home()/".local/share/lorapulse/doctor-dashboard")
    p.add_argument("--application",required=True)
    p.add_argument("--tenant",default="ttn")
    p.add_argument("--device",action="append",default=[])
    p.add_argument("--enable",action="store_true",help="Seulement après avoir saisi les credentials dans Node-RED.")
    a=p.parse_args()
    print("Node-RED doit être arrêté. Confirmer l'adaptation d'un runtime de test, jamais une installation active.")
    if input("Continuer [y/N] ").strip().lower() not in ("y","yes","o","oui"):p.exit(1,"Annulé.\n")
    configure(a.runtime,a.application,a.tenant,a.device,a.enable)
