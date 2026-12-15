# Simulation ECG

PicoECG-Sim est un projet tiers fourni dans le cadre du cours : PC avec interface Python, Raspberry Pi Pico v1 avec firmware MicroPython et carte d'extension DAC. Le simulateur charge 3600 échantillons 16 bits et les rejoue en boucle à 360 Hz par DMA/PIO. Récupérer le projet original auprès de l'enseignant ; son URL n'a pas été fournie. Respecter les licences GPL (logiciels), CERN-OHL-S (matériel), CC BY 4.0 (documentation) et celles des données d'origine.

Depuis le dossier `tools` du simulateur sur Windows :

```powershell
python.exe -m pip install -r .\requirements-gui.txt
python.exe .\app-gui-simulateur.py
```

Connecter le Pico, sélectionner son port COM, ouvrir un fichier CSV de `profiles/`, envoyer les données puis lancer la simulation. Les quatre profils fournis ici sont synthétiques, en une colonne sans en-tête, 3600 échantillons.

| Fichier | Cible | Usage |
|---|---:|---|
| `ECG_normal_72BPM.csv` | 72 | État normal avec légère variation |
| `ECG_alerte_haute_150BPM.csv` | 150 | Alerte haute |
| `ECG_alerte_basse_36BPM.csv` | 36 | Alerte basse |
| `ECG_alerte_basse_18BPM.csv` | 18 | Test hors plage, RR rejeté par le firmware actuel |

Les valeurs sont des cibles de simulation ; les BPM mesurés dépendent du seuil ADC et de la restitution analogique. Aucun enregistrement clinique n'est inclus.
