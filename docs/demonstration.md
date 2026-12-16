# Déroulé de démonstration

1. Brancher uniquement le simulateur ECG à la carte, puis l'Arduino à la Raspberry Pi. Démarrer le runtime local et ouvrir Surveillance. Charger les profils synthétiques 72, 150, 36 et 18 BPM ; attendre la confirmation expérimentale et observer BPM, RR, tracé, signalements et compteurs de pertes.
2. Ouvrir Historique local, demander 60 secondes, parcourir l'enregistrement. La conservation vise sept jours ; pendant la démonstration, utiliser les données récemment capturées.
3. Démarrer le serveur médecin : les trois simulations se remplissent au fil du temps. Avec SuperMedecin créer/affecter au besoin les comptes DrSilanus et Fabrice. Tester la séparation des accès (Fabrice ne voit aucun patient ; DrSilanus les 3 simulations).
4. Ouvrir une simulation ; parcourir historique et signalements, modifier les paramètres, observer l'acquittement et le journal. Ce test n'envoie aucun downlink réel.
5. Si une passerelle est disponible : réactiver le radio après configuration privée des clés et du décodeur TTN ; attendre join et uplink ; vérifier découverte, finalisation/affectation, RSSI/SNR. Envoyer une configuration, attendre ACK, contrôler le paramétrage effectif. Un simple état connecté MQTT ne prouve pas une liaison radio.
6. Montrer les protections : connexion, droits distincts, limitation de tentatives sur un identifiant fictif et MQTT TLS. Ne pas afficher les clés, hashes ni mots de passe.

En l'absence de passerelle, présenter clairement les scenarios simulés comme tels ; ne pas annoncer un downlink réel validé. Le firmware peut rester en mode radio off pour les essais locaux.
