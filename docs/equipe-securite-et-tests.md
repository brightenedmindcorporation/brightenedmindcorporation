# Équipe, traçabilité, finances : sécurité et tests avant publication

Tout ce qui suit est construit **en local, non publié**. Cette fiche dit quoi poser dans Firebase et comment tester avant de publier.

## 1. Règles de sécurité Firestore à ajouter

Toutes ces données sont lues et écrites **uniquement par le serveur du site** (qui contourne les règles). Aucun navigateur ne doit y toucher directement. À ajouter dans la console Firebase, onglet Firestore, Règles, à l'intérieur de `match /databases/{database}/documents { ... }` :

```
// Équipe, traçabilité, factures, rapports : serveur seulement.
match /staff/{id}       { allow read, write: if false; }
match /staffProfiles/{id}   { allow read, write: if false; }
match /staffPrivate/{id}    { allow read, write: if false; }   // identité, adresse, pièce d'identité
match /staffIdScans/{id}    { allow read, write: if false; }   // photos des pièces d'identité
match /staffSignatures/{id} { allow read, write: if false; }
match /attendance/{id}      { allow read, write: if false; }   // pointage
match /leaveRequests/{id}   { allow read, write: if false; }   // congés
match /workCertificates/{id} { allow read, write: if false; } // attestations de travail
match /payrollRuns/{id}     { allow read, write: if false; }   // paie : mois et état
match /payslips/{id}        { allow read, write: if false; }   // fiches de paie (confidentielles)
match /engagements/{id}    { allow read, write: if false; }   // formulaires d'engagement (contrat, rémunération)
match /serviceCards/{id}    { allow read, write: if false; }   // cartes de service (la vérification publique passe par le serveur)
match /auditTrail/{id}  { allow read, write: if false; }
match /invoices/{id}    { allow read, write: if false; }
match /teamReports/{id} { allow read, write: if false; }
match /ledger/{id}      { allow read, write: if false; }
match /settings/{id}    { allow read, write: if false; }
```

Pourquoi c'est important : sans cela, une personne connectée qui connaît l'outil Firebase pourrait lire ou réécrire le journal de traçabilité, ce qui détruirait sa valeur de preuve.

Vérifications avant d'enregistrer les règles :
- `ledger` et `settings` ne sont utilisés que par le serveur dans le code actuel (vérifié). Si une règle existe déjà pour eux dans la console, gardez la plus stricte.
- Après publication des règles, ouvrez le site (tableau de bord étudiant, Finances de l'administration) : tout doit continuer à fonctionner. Si une page se vide, c'est qu'elle lisait directement une de ces collections : remettez l'ancienne règle et prévenez-moi.

## 2. Comptes de test à créer (onglet Équipe, par le DG)

Utilisez des adresses que vous contrôlez (par exemple des alias de votre boîte).

| Compte | Rôle | Département |
|---|---|---|
| test-directeur-academia | Directeur | BM Academia |
| test-agent-academia | Agent | BM Academia |
| test-directeur-com | Directeur | BM Communication |
| test-audit | Cabinet d'audit | (aucun) |

## 3. Liste de contrôle

**Comptes**
- [ ] Le DG crée un compte : l'e-mail d'invitation arrive, le lien permet de choisir un mot de passe, la connexion se fait sur /admin.
- [ ] Un second directeur dans le même département est refusé.
- [ ] Désactiver un compte : la personne ne peut plus se connecter.

**Accès par rôle**
- [ ] Agent Academia : voit Étudiants, Finances, Factures, Rapports, Traçabilité. Rien d'autre.
- [ ] Directeur Communication : ne voit pas les étudiants.
- [ ] Cabinet d'audit : Finances, Factures, Rapports, Traçabilité ; aucun bouton pour enregistrer ou modifier.
- [ ] Un étudiant ou un professeur qui ouvre /admin est refusé.

**Argent**
- [ ] Agent enregistre une entrée de 20 $ : visible chez lui, chez son directeur et chez le DG ; un autre agent ne la voit pas.
- [ ] Agent enregistre une dépense de 60 $ : « À approuver par le DG », non comptée dans les soldes, notification chez le DG.
- [ ] DG approuve : la dépense compte. DG refuse (avec motif) : elle ne compte pas, le motif est visible.
- [ ] Dépense de 30 $ : passe sans approbation.
- [ ] Agent ne peut ni modifier, ni annuler, ni supprimer. Le directeur du département le peut.
- [ ] Le DG change le seuil : la nouvelle valeur s'applique.

**Étudiants (Academia)**
- [ ] Agent inscrit un étudiant : trace dans la traçabilité.
- [ ] Agent ne peut pas approuver ni refuser une inscription ; le directeur et le DG le peuvent, avec trace.
- [ ] Seul le DG supprime définitivement une inscription ou un étudiant.

**Factures et audit**
- [ ] Enregistrer une facture avec PDF : le fichier s'ouvre. Même numéro deux fois : refusé.
- [ ] Le cabinet marque « Contrôlée » puis « À justifier » (remarque obligatoire) : visible par l'équipe, trace écrite.
- [ ] Export Excel des factures, de la traçabilité et des finances.

**Dossier personnel et signature**
- [ ] À la première connexion, la personne est amenée sur « Mon profil » et ne peut pas aller ailleurs tant que photo, téléphone, naissance, adresse, pièce d'identité (type, numéro, recto) et personne à prévenir ne sont pas fournis.
- [ ] Photo : prise ou choisie, recadrée en carré, visible dans la barre latérale.
- [ ] Pièce d'identité : l'image n'a pas de lien public ; seule la personne et le DG la voient ; chaque ouverture par le DG apparaît dans la traçabilité.
- [ ] Signature : scan ou dessin ; le fond blanc disparaît ; un reçu établi par cette personne porte sa signature et son nom ; sans signature, le reçu est comme avant.
- [ ] Un directeur ou un agent ne peut pas ouvrir le dossier d'un collègue.
- [ ] Le poste libre (ex. « Responsable des inscriptions ») s'affiche à la place du niveau d'accès dans la barre latérale, la traçabilité et les rapports.

**Administration et Directeur Général (deux comptes distincts)**
- [ ] Le compte d'administration (celui du propriétaire du site) garde l'administration complète, et il est le seul à créer les comptes, y compris celui du Directeur Général.
- [ ] Dans Équipe, le rôle « Directeur Général » existe ; un second DG actif est refusé tant que le premier n'est pas désactivé (passation).
- [ ] Le DG se connecte sur /admin avec son compte : il arrive sur sa propre page de travail (barre latérale « Direction Générale »), voit tous les départements, approuve les dépenses, approuve et imprime les cartes, et accède aux engagements. Il ne gère pas les comptes et ne voit pas les pièces d'identité des autres.
- [ ] Le DG reçoit les rapports par e-mail comme l'administration.

**Département des Ressources Humaines**
- [ ] Dans Équipe, « Ressources Humaines » existe parmi les départements ; un directeur RH et des agents RH peuvent être créés.
- [ ] Le directeur RH voit : Personnel, Engagements, Paie, Congés ; il signe les engagements, y met fin, valide et paie la paie, décide des congés et délivre les attestations de travail.
- [ ] Un agent RH prépare (engagements en brouillon, fiches de paie, ajustements) mais ne peut ni signer, ni valider, ni payer : celui qui prépare la paie n'est jamais celui qui la valide.
- [ ] Personnel : effectif, congés du jour, dossiers incomplets, contrats finissant sous 60 jours ; ni numéro de pièce, ni salaire.
- [ ] Un employé fait une demande dans « Mes congés » (jours ouvrés du lundi au vendredi) ; le RH accorde ou refuse (motif obligatoire) ; l'employé reçoit un e-mail ; deux congés qui se chevauchent sont refusés.
- [ ] Attestation de travail : numérotée ATT-AAAA-NNNN, uniquement pour un engagement signé ou terminé, tracée ; elle ne montre jamais le salaire.
- [ ] La création des comptes reste à l'administration.

**Le Directeur Général crée des comptes**
- [ ] Connecté comme Directeur Général : un onglet « Équipe » apparaît ; on peut créer un directeur, un agent ou un cabinet d'audit (pas un autre Directeur Général).
- [ ] Il ne voit ni la liste des comptes, ni les dossiers personnels, et ne peut ni désactiver ni supprimer (réservé à l'administration).
- [ ] La création apparaît dans la traçabilité, au nom du Directeur Général.

**Paiement par acomptes (mensualité des étudiants)**
- [ ] Finances > Paiement reçu > étudiant > « Paiement partiel (acompte) » : 20 $ sur 50 $ donnent un accès proportionnel (environ 12 jours), le journal écrit « Acompte de 20 $ · il reste 30 $ à payer ».
- [ ] Le minimum accepté est 10 % de la mensualité (5 $ pour 50 $), sauf pour finir exactement le reste.
- [ ] « Payer le reste (30 $) » finit la mensualité : la nouvelle échéance est la date mensuelle normale.
- [ ] Un paiement plus grand que le reste finit le mois et entame le suivant.
- [ ] Sur son tableau de bord, l'étudiant voit « il vous reste 30 $ à payer pour compléter la mensualité » ; les rappels demandent le reste, pas la mensualité entière.
- [ ] Annuler un acompte remet l'étudiant exactement dans son état d'avant ; le rétablir le ré-applique.
- [ ] Un paiement en mois entiers (comme avant) donne exactement les mêmes dates qu'avant.

**Présences et pointage**
- [ ] Sur l'accueil de chaque agent, la carte « Ma présence aujourd'hui » : « J'arrive » (au bureau ou à distance) puis « Je pars » ; l'heure est celle du serveur ; un deuxième pointage est refusé.
- [ ] Horaires par défaut 9 h 30 – 17 h avec 1 h de repos (6 h 30 de travail), lundi à vendredi ; un retard compte dès 9 h 31 (tolérance réglable).
- [ ] Onglet Présences (RH) : la journée avec chaque personne (présent, en retard, absent, absent justifié, en congé), « Marquer » pour ceux du bureau ou sans compte, « Corriger » avec un motif obligatoire, « Imprimer la feuille de présence ».
- [ ] Vue Mois : jours présents, retards, absences non justifiées, congés, heures ; export Excel.
- [ ] Horaires et jours fériés réglables par le directeur RH ; les jours fériés ne comptent pas comme absences.
- [ ] Dans « Ajuster » une fiche de paie : les présences du mois et la retenue d'absences proposée (à valider ou non).
- [ ] Un congé accordé n'est jamais compté comme absence.

**Rémunérations (salaire de base de chacun)**
- [ ] Onglet Rémunérations : une carte par personne (avec ou sans compte), avec le salaire, la devise, le contrat, le début et le mode de paiement.
- [ ] « Enregistrer en brouillon » crée (ou corrige) le formulaire d'engagement ; « Enregistrer et marquer signé » (directeur RH ou direction) met la personne sur la liste de paie.
- [ ] Une personne sans compte, saisie par « Nouveau formulaire d'engagement », apparaît dans Rémunérations et dans la paie.
- [ ] « Préparer la paie » liste, en avertissement, tout compte actif qui n'a pas d'engagement signé : personne n'est oublié sans que vous le sachiez.
- [ ] « Avenant de salaire » (Engagements, engagement signé) : nouveau salaire à partir d'un mois ; les fiches d'avant gardent l'ancien salaire ; l'historique est conservé.

**Paie (fiches de paie)**
- [ ] Onglet Paie : même avant toute préparation, la liste « Le personnel de BM pour le mois » montre chaque personne (avec ou sans compte) : « Sera payé », « Fiche prête » ou « Non payé » avec la raison (pas d'engagement, engagement non signé, pas de salaire) et un bouton « Renseigner les salaires ».
- [ ] Onglet Paie (administration et DG seulement) : « Préparer la paie » crée une fiche par engagement signé en cours, avec la rémunération du formulaire ; un nouvel arrivé en cours de mois est payé au prorata des jours.
- [ ] « Ajuster » : primes, retenues (avance, absence), personnes à charge, mode de paiement ; le net se recalcule en direct ; un net négatif est refusé.
- [ ] Retenues légales désactivées par défaut. Les activer applique CNSS (5 % salarié, 13 % employeur) et l'IPR ; **faire confirmer ces règles par votre comptable ou le cabinet d'audit avant la première vraie paie**.
- [ ] « Valider » verrouille les fiches ; « Rouvrir » permet de corriger tant que ce n'est pas payé.
- [ ] « Enregistrer le paiement » : date, références ; les salaires entrent au journal des finances (catégorie Salaires, par département), chaque agent reçoit un e-mail, la traçabilité ne montre aucun montant individuel.
- [ ] L'agent voit sa fiche dans « Ma paie » (uniquement la sienne, uniquement une fois payée) et un encart sur son accueil ; il peut l'imprimer ou l'enregistrer en PDF.
- [ ] Un directeur, un agent ou le cabinet d'audit ne voit jamais la paie des autres.

**Engagements (formulaire d'engagement du personnel)**
- [ ] L'administration et le DG voient l'onglet Engagements ; aucun autre rôle.
- [ ] Création d'un formulaire (identité, poste, contrat, rémunération, pièces remises), numéro ENG-AAAA-NNNN, état Brouillon.
- [ ] Impression A4 : en-tête, sections, engagements de l'agent, zones de signature, sceau, signature de la personne qui imprime si elle en a une.
- [ ] « Enregistrer la signature » le passe en cours ; un formulaire signé ne se modifie plus ; « Mettre fin » demande un motif.
- [ ] La traçabilité ne montre jamais le salaire.

**Concordance de la pièce d'identité**
- [ ] Un même numéro de pièce ne peut pas être enregistré pour deux comptes (espaces, tirets et majuscules ne comptent pas).
- [ ] Dès que type, numéro et photo du recto sont fournis, la pièce passe à « Pièce à vérifier » (visible dans Équipe).
- [ ] L'administration ouvre le dossier, affiche les images, compare numéro, date de naissance et nom, puis « Conforme » ou « Non conforme » (avec le motif, montré à la personne).
- [ ] Une fois vérifiée, la personne ne peut plus modifier type, numéro, date de naissance, expiration ni remplacer la photo ; seule l'administration le peut, et cela remet la pièce à « à vérifier ».
- [ ] Une pièce « non conforme » corrigée par la personne repasse à « à vérifier ».
- [ ] L'approbation d'une carte de service pour un membre de l'équipe est refusée tant que sa pièce n'est pas vérifiée.

**Carte : QR code et signature**
- [ ] Le QR code est au recto, en bas à droite ; le scanner ouvre /verification avec le numéro et le code déjà remplis.
- [ ] La signature enregistrée dans le profil du titulaire apparaît dans la case « Signature du titulaire » au verso (aperçu, PDF, photo, impression).
- [ ] Une carte saisie à la main est rattachée automatiquement au compte de la personne quand le nom correspond à un seul compte ; sinon, choisir la personne dans la liste « Remplir avec une personne de l'équipe ».

**Matricules automatiques**
- [ ] Chaque compte d'équipe créé reçoit un matricule `BM-0001`, `BM-0002`… visible dans Équipe, dans « Mon profil » et dans le dossier ; les comptes déjà créés en reçoivent un à l'ouverture de l'onglet Équipe.
- [ ] La carte de service reprend automatiquement le matricule de son titulaire ; pour une personne sans compte, un nouveau numéro est attribué. Plus de saisie à la main.
- [ ] Le formulaire d'engagement reprend le matricule quand la personne est choisie dans l'équipe.
- [ ] Un matricule ne change jamais (changement de poste ou de département compris) et n'est jamais attribué deux fois.

**Voir et prendre sa carte avant l'impression**
- [ ] Dès l'approbation, la personne concernée (si la carte a été faite pour un membre de l'équipe) et celle qui l'a demandée voient la carte dans Cartes, en grand, recto et verso.
- [ ] Sur l'accueil de la personne, un encart « Ma carte de service » apparaît avec « Voir et télécharger ma carte ».
- [ ] « Télécharger en PDF » donne 2 pages au format carte (recto puis verso) ; « Photo du recto » et « Photo du verso » donnent des images PNG.
- [ ] Une demande encore en attente se voit mais ne se télécharge pas ; une carte révoquée ou refusée ne se télécharge pas.

**Recadrage des photos**
- [ ] Photo de profil, photo de carte de service et photo donnée à la création d'un compte : une fenêtre de recadrage s'ouvre (déplacer, zoomer, tourner) avant l'envoi.

**Cartes de service**
- [ ] Un agent remplit la demande, voit le recto et le verso, l'envoie : elle apparaît « En attente » chez le DG, avec une trace.
- [ ] Le DG approuve (numéro BMC-AAAA-NNNN, date de validité), puis imprime : page 1 recto, page 2 verso, format carte 85,6 × 54 mm ; la carte passe à « Émise ».
- [ ] Le DG crée directement la carte de quelqu'un : elle est approuvée, prête à imprimer.
- [ ] Un directeur ou un agent ne peut ni approuver, ni imprimer, ni révoquer.
- [ ] La page /verification confirme une carte valide avec numéro + code (imprimés au dos) ; une carte révoquée est signalée ; un mauvais code ne dit rien.

**Traçabilité et rapports**
- [ ] Chaque action ci-dessus apparaît dans la traçabilité avec la bonne personne.
- [ ] Aucun bouton ne permet de modifier ou d'effacer une ligne de traçabilité.
- [ ] Onglet Rapports : le rapport du jour, de la semaine et du mois existe ; le DG reçoit l'e-mail ; l'agent ne voit que sa ligne.

## 4. Ce qui n'est pas couvert (à décider)
- Les autres onglets de l'administration (courrier, certificats, annonces, etc.) restent réservés au DG.
- Les fichiers de factures sont sur Cloudinary avec un lien long non devinable, mais ouvrable par quiconque a le lien.
- Il n'y a pas d'émission de factures normalisées auprès de l'administration fiscale : le site enregistre celles que vous émettez ailleurs.
