NIGHTLIFE — Staff Application Portal (Fixed & Updated)

1) Copie .env.example vers .env :
   cp .env.example .env
   Modifie ADMIN_USER / ADMIN_PASS (ou ajoute plusieurs comptes dans ADMIN_USERS).

2) Lance le serveur (Node 18+ requis, zéro dépendance) :
   node server.js

3) Ouvre http://TON_IP:3000 -> clique sur "Admin" en haut à gauche.
   - Tous les admins connectés voient toutes les candidatures en temps réel (stockées dans data.json sur le serveur).
   - Configure ton lien Webhook Discord directement dans le Dashboard Admin.
   - Cliquez sur "Accepter & Envoyer" ou "Refuser & Envoyer" (avec une note/raison optionnelle) pour envoyer l'embed sur Discord.
   - Cliquez sur "Supprimer" à côté de Accepter/Refuser pour supprimer définitivement une candidature.
