# Firmware Holter

Matériel : The Things Uno (ATmega32U4 à 16 MHz, modem LoRaWAN sur Serial1). Installer Arduino IDE, le support de carte correspondant et la bibliothèque `TheThingsNetwork`. Ouvrir `LoRaPulse/LoRaPulse.ino`.

```bash
cp arduino/LoRaPulse/secrets.example.h arduino/LoRaPulse/secrets.h
```

Renseigner les identifiants TTN OTAA dans `secrets.h` (AppEUI/JoinEUI, AppKey). Ne jamais committer ce fichier. Renouveler les anciennes clés si elles ont été divulguées.

Connecter la sortie analogique du simulateur à A0 et les masses ensemble ; vérifier au préalable la plage de tension compatible avec l'ADC. Brancher le port USB sur la Raspberry. Le firmware fourni active LoRa et le Serial local et désactive le debug. Pour un essai local sans passerelle, mettre `ACTIVER_LORA` à 0 avant compilation ; les identifiants fictifs du modèle suffisent alors.

## Paramètres

| Paramètre | Valeur |
|---|---|
| Acquisition | Timer1, environ 360 Hz |
| Seuil ADC montant / retour | 370 / 350 |
| Période réfractaire | 300 ms |
| BPM acceptés (filtre) | 20–250, sous réserve de la période réfractaire |
| Alerte basse | <= 50 BPM |
| Alerte haute | >= 130 BPM |
| Confirmation | 10 secondes (sur les événements RR traités) |
| USB série | 115200, lignes ASCII `BPMx10,ALERTE` |
| LoRa | EU868, moyenne toutes les 5 minutes |

Exemple `724,0` : 72,4 BPM, état normal. Les états sont 0 (normal), 1 (haut), 2 (bas). Le port USB CDC du Leonardo est virtuel.

La période réfractaire limite effectivement la détection des rythmes rapides à environ 200 BPM ; le seuil de 250 n'annule pas cette limite. L'interruption Timer1 et la file RR réduisent les pertes dues aux tâches bloquantes, sans les garantir absentes. Voir [limitations](../docs/limitations.md).
