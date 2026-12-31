/**
 * BM Events: the services, one page each (/evenements/<slug>) with its own quote request (/evenements/<slug>/devis).
 *
 * DRAFT CONTENT to confirm with the administration: the list of items and the answers of each FAQ describe how BM Events
 * is expected to work. The prices are INVENTED EXAMPLES (US dollars) used to design the pages: replace them with the
 * real tariff, then set SHOW_EXAMPLE_PRICES to false.
 */
export const SHOW_EXAMPLE_PRICES = true;

export type QuoteField =
  | { id: string; label: string; type: "text"; placeholder?: string; hint?: string }
  | { id: string; label: string; type: "number"; placeholder?: string; hint?: string; min?: number }
  | { id: string; label: string; type: "select"; options: string[]; hint?: string }
  | { id: string; label: string; type: "checks"; options: string[]; hint?: string }
  | { id: string; label: string; type: "textarea"; placeholder?: string; hint?: string };

export interface EventService {
  slug: string;
  title: string;
  /** Name sent with the quote request (shown in the administration's "Devis" tab). */
  quote: string;
  icon: "speaker" | "sparkles" | "armchair" | "tent" | "truck" | "boxes";
  image: string;
  tagline: string;
  intro: string;
  items: string[];
  /** Why people choose it / what makes the service reliable. */
  strengths: { title: string; text: string }[];
  ideal: string[];
  prices: [string, string][];
  /** The questions that make the quote precise, specific to this service. */
  fields: QuoteField[];
  steps: { t: string; d: string }[];
  faq: { q: string; a: string }[];
  /** Whether a photo of inspiration can be attached to the request. */
  photo?: boolean;
}

export const OCCASIONS = ["Mariage ou dot", "Anniversaire", "Conférence ou séminaire", "Culte ou cérémonie religieuse", "Fête d'entreprise", "Funérailles ou deuil", "Autre"];

export const EVENT_SERVICES: EventService[] = [
  {
    slug: "sonorisation",
    title: "Sonorisation",
    quote: "Événements — Sonorisation",
    icon: "speaker",
    image: "/events/sonorisation.webp",
    tagline: "Des voix claires et un son qui porte, du premier discours à la dernière danse.",
    intro:
      "Un bon événement commence par un son juste : on entend l'orateur au fond de la salle, la musique est belle sans être agressive. Nous louons le matériel adapté à votre lieu et à votre nombre d'invités, et un technicien peut l'installer et le surveiller pendant toute la cérémonie.",
    items: ["Baffles et enceintes selon la taille de la salle ou de l'espace extérieur", "Micros filaires et micros sans fil (orateurs, animateur, chanteurs)", "Table de mixage et amplificateurs", "Installation, réglages et test avant l'arrivée des invités", "Technicien son sur place pendant l'événement"],
    strengths: [
      { title: "Matériel dimensionné", text: "Nous ne vous louons pas « du gros » par défaut : la puissance est choisie selon le lieu et le public, pour un son net sans gaspiller votre budget." },
      { title: "Test avant les invités", text: "Tout est installé et essayé avant l'ouverture : pas de larsen ni de micro qui coupe au milieu du discours." },
      { title: "Un technicien si vous le souhaitez", text: "Vous profitez de votre journée, quelqu'un s'occupe des réglages, du volume et des micros." },
    ],
    ideal: ["Mariages et dots", "Conférences et séminaires", "Cultes et cérémonies", "Fêtes et anniversaires"],
    prices: [["Baffle 500 W (par jour)", "25 $"], ["Micro sans fil (par jour)", "10 $"], ["Table de mixage (par jour)", "30 $"], ["Technicien son (par événement)", "50 $"]],
    fields: [
      { id: "micros", label: "Combien de micros ?", type: "number", min: 0, placeholder: "ex. 4", hint: "Orateurs, animateur, chanteurs…" },
      { id: "music", label: "Qu'est-ce qui sera diffusé ?", type: "select", options: ["Discours et voix seulement", "Musique (playlist ou téléphone)", "DJ", "Musiciens ou chorale en direct", "Un mélange de tout"] },
      { id: "hours", label: "Durée d'utilisation (heures)", type: "number", min: 1, placeholder: "ex. 8" },
      { id: "technician", label: "Technicien son sur place ?", type: "select", options: ["Oui, pendant tout l'événement", "Oui, seulement à l'installation", "Non, nous nous en occupons", "Je ne sais pas encore"] },
    ],
    steps: [
      { t: "Visite ou description du lieu", d: "Taille de la salle ou de l'espace, intérieur ou extérieur, nombre d'invités : cela décide la puissance nécessaire." },
      { t: "Proposition de matériel", d: "Nous vous écrivons le matériel proposé et son prix, sans engagement." },
      { t: "Installation et test", d: "Le matériel arrive avant l'événement, il est installé et essayé." },
      { t: "Pendant et après", d: "Le technicien reste sur place si vous l'avez choisi, puis le matériel est repris." },
    ],
    faq: [
      { q: "Comment savoir quelle puissance il me faut ?", a: "Dites-nous le lieu, intérieur ou extérieur, et le nombre d'invités : nous vous proposons le matériel adapté dans le devis. En cas de doute, nous préférons vous conseiller que vous faire louer trop." },
      { q: "Le technicien est-il obligatoire ?", a: "Non. Vous pouvez louer le matériel seul, mais pour une cérémonie importante nous vous conseillons un technicien : il règle les micros et le volume pendant l'événement." },
      { q: "Faut-il prévoir l'électricité ?", a: "Oui, une alimentation électrique est nécessaire sur le lieu. Précisez dans votre demande si elle est disponible, nous vous dirons ce qu'il faut prévoir." },
      { q: "Puis-je louer quelques heures seulement ?", a: "Dites-nous la durée dans votre demande : le devis en tient compte." },
    ],
  },
  {
    slug: "decoration",
    title: "Décoration",
    quote: "Événements — Décoration",
    icon: "sparkles",
    image: "/events/decoration.webp",
    tagline: "Une salle qui change d'ambiance et des photos dont on se souvient.",
    intro:
      "La décoration donne le ton de la journée. Vous nous dites l'occasion, les couleurs et l'ambiance voulues, nous proposons une décoration de scène, de salle et d'entrée qui correspond à votre budget, et nous la montons avant l'arrivée des invités.",
    items: ["Décoration de salle et de scène", "Fonds de scène, rideaux et tentures", "Éclairage d'ambiance", "Arche, tapis rouge et accessoires", "Montage avant l'événement et démontage après"],
    strengths: [
      { title: "À vos couleurs", text: "Thème, couleurs, photos d'inspiration : nous partons de ce que vous imaginez et nous l'adaptons à votre lieu." },
      { title: "Prête à l'heure", text: "Le montage est fini avant l'arrivée des invités, pour que vous les accueilliez sereinement." },
      { title: "Tout en un", text: "Combinez avec la sonorisation et le mobilier : une seule équipe, un seul devis." },
    ],
    ideal: ["Mariages et dots", "Anniversaires", "Fêtes d'entreprise", "Cérémonies et réceptions"],
    prices: [["Décoration de scène simple", "150 $"], ["Arche fleurie", "80 $"], ["Tapis rouge (par mètre)", "5 $"], ["Rideaux et fond de scène", "100 $"]],
    photo: true,
    fields: [
      { id: "theme", label: "Thème ou style souhaité", type: "text", placeholder: "ex. élégant, traditionnel, moderne, simple" },
      { id: "colors", label: "Couleurs souhaitées", type: "text", placeholder: "ex. blanc et or, bordeaux, bleu roi" },
      { id: "elements", label: "Que voulez-vous décorer ?", type: "checks", options: ["Scène et fond de scène", "Arche d'entrée", "Tapis rouge", "Rideaux et tentures", "Éclairage d'ambiance", "Tables et table d'honneur", "Entrée de la salle"], hint: "Cochez tout ce qui vous intéresse." },
      { id: "setup", label: "Quand peut-on entrer dans la salle pour monter ?", type: "text", placeholder: "ex. la veille à 16 h, ou le jour même dès 7 h" },
    ],
    steps: [
      { t: "Vos idées", d: "Thème, couleurs, photos d'inspiration : vous pouvez joindre une image à votre demande." },
      { t: "Proposition et devis", d: "Nous vous proposons les éléments de décoration et leur prix." },
      { t: "Montage", d: "L'équipe installe la décoration avant l'arrivée des invités." },
      { t: "Démontage", d: "Après l'événement, tout est démonté et repris." },
    ],
    faq: [
      { q: "Puis-je vous montrer une photo de ce que je veux ?", a: "Oui, joignez-la à votre demande de devis : nous partons de votre inspiration et nous vous disons ce qui est possible." },
      { q: "Peut-on visiter la salle avant ?", a: "C'est même conseillé pour les grosses décorations : indiquez le lieu, nous prévoirons un passage ou nous vous demanderons des photos et des mesures." },
      { q: "Qui monte et démonte ?", a: "Notre équipe, avant puis après l'événement. Dites-nous à quelle heure la salle est accessible." },
      { q: "Et si mon budget est serré ?", a: "Donnez-nous votre budget approximatif : nous proposons d'abord les éléments qui font le plus d'effet, par exemple la scène et l'entrée." },
    ],
  },
  {
    slug: "mobilier",
    title: "Location de mobilier",
    quote: "Événements — Location de mobilier",
    icon: "armchair",
    image: "/events/mobilier.webp",
    tagline: "Chaises, tables, nappes et fauteuils : vos invités sont bien installés.",
    intro:
      "Que vous receviez trente personnes ou plusieurs centaines, nous louons les chaises et les tables qu'il faut, avec housses, nappes et chemins de table pour une présentation soignée, et un espace d'honneur pour vos invités importants.",
    items: ["Chaises, avec ou sans housses", "Tables rondes ou rectangulaires", "Nappes et chemins de table", "Fauteuils d'honneur et espace VIP", "Livraison, installation et reprise (avec le service Logistique)"],
    strengths: [
      { title: "Le bon nombre", text: "Nous vous aidons à calculer le nombre de chaises et de tables selon vos invités et la place disponible." },
      { title: "Présentation soignée", text: "Housses, nappes et chemins de table pour que l'ensemble ait l'air pensé, pas improvisé." },
      { title: "On s'occupe du transport", text: "Ajoutez la livraison et la reprise : vous n'avez rien à porter." },
    ],
    ideal: ["Mariages et dots", "Conférences et séminaires", "Cultes et cérémonies", "Réceptions et repas de famille"],
    prices: [["Chaise avec housse (l'unité)", "1,5 $"], ["Table ronde (l'unité)", "8 $"], ["Nappe et chemin de table", "3 $"], ["Fauteuil d'honneur", "15 $"]],
    fields: [
      { id: "chairs", label: "Nombre de chaises", type: "number", min: 0, placeholder: "ex. 150" },
      { id: "tables", label: "Nombre de tables", type: "number", min: 0, placeholder: "ex. 20", hint: "Une table ronde accueille en général 8 à 10 personnes." },
      { id: "tableType", label: "Type de tables", type: "select", options: ["Rondes", "Rectangulaires", "Les deux", "Je ne sais pas encore"] },
      { id: "linen", label: "Présentation", type: "checks", options: ["Housses de chaises", "Nappes", "Chemins de table", "Fauteuils d'honneur", "Espace VIP"] },
      { id: "delivery", label: "Livraison et reprise ?", type: "select", options: ["Oui, livrez et reprenez", "Oui, livraison seulement", "Non, nous viendrons chercher", "À discuter"] },
    ],
    steps: [
      { t: "Combien d'invités ?", d: "Nous calculons avec vous chaises et tables selon l'espace." },
      { t: "Devis", d: "Un prix clair, avec la livraison si vous la souhaitez." },
      { t: "Livraison et installation", d: "Le mobilier est installé selon votre plan de salle." },
      { t: "Reprise", d: "Après l'événement, nous reprenons tout." },
    ],
    faq: [
      { q: "Combien de chaises pour mes invités ?", a: "Une chaise par invité, plus quelques-unes en réserve. Pour les tables rondes, comptez 8 à 10 personnes par table." },
      { q: "Les housses sont-elles incluses ?", a: "Elles sont proposées en option : cochez-les dans votre demande et elles apparaîtront dans le devis." },
      { q: "Qui installe les chaises et les tables ?", a: "Avec la livraison, notre équipe les installe selon votre plan de salle." },
      { q: "Peut-on commander à la dernière minute ?", a: "Cela dépend de notre disponibilité à votre date : écrivez-nous au plus tôt, surtout les week-ends et en période de fêtes." },
    ],
  },
  {
    slug: "baches-chapiteaux",
    title: "Bâches et chapiteaux",
    quote: "Événements — Bâches et chapiteaux",
    icon: "tent",
    image: "",
    tagline: "Un espace couvert pour que le soleil et la pluie ne gâchent pas la fête.",
    intro:
      "Pour une cérémonie en plein air, la couverture fait toute la différence. Nous installons des bâches et des chapiteaux de la taille qu'il faut, montés solidement sur votre terrain, et nous les démontons après l'événement.",
    items: ["Bâches et chapiteaux de différentes tailles", "Montage et démontage par notre équipe", "Espaces couverts pour cérémonies en plein air", "Possibilité de combiner plusieurs couvertures pour un grand espace"],
    strengths: [
      { title: "À la bonne taille", text: "Nous calculons la surface selon vos invités et le mobilier, pour que personne ne reste hors de l'ombre." },
      { title: "Monté solidement", text: "Un montage sérieux, adapté au sol de votre terrain, pour tenir toute la journée." },
      { title: "Clé en main", text: "Montage, démontage et reprise : vous n'avez qu'à profiter." },
    ],
    ideal: ["Mariages et dots en plein air", "Funérailles et deuils", "Cultes et cérémonies", "Fêtes de quartier ou d'entreprise"],
    prices: [["Bâche 10 × 10 m", "120 $"], ["Chapiteau 10 × 20 m", "300 $"], ["Montage et démontage", "60 $"]],
    fields: [
      { id: "width", label: "Largeur souhaitée (mètres)", type: "number", min: 1, placeholder: "ex. 10" },
      { id: "length", label: "Longueur souhaitée (mètres)", type: "number", min: 1, placeholder: "ex. 20", hint: "Si vous ne connaissez pas les dimensions, laissez vide : nous calculerons avec votre nombre d'invités." },
      { id: "ground", label: "Nature du sol", type: "select", options: ["Terre ou herbe", "Béton ou pavé", "Sable", "Je ne sais pas"] },
      { id: "days", label: "Nombre de jours", type: "number", min: 1, placeholder: "ex. 1" },
      { id: "access", label: "Accès au terrain", type: "select", options: ["Facile, la voiture arrive jusqu'au terrain", "Moyen, quelques mètres à pied", "Difficile ou je ne sais pas"] },
    ],
    steps: [
      { t: "Votre terrain", d: "Dimensions, sol et accès : nous vous posons quelques questions simples." },
      { t: "Devis", d: "La taille proposée et le prix, montage compris." },
      { t: "Montage", d: "Installé avant l'événement et vérifié." },
      { t: "Démontage", d: "Retiré après l'événement." },
    ],
    faq: [
      { q: "Quelle taille choisir ?", a: "Comptez environ 1 m² par personne assise avec le mobilier : pour 100 invités, environ 100 à 150 m². Nous vous conseillons dans le devis." },
      { q: "Le montage est-il compris ?", a: "Le montage et le démontage sont proposés avec le service ; ils sont indiqués ligne par ligne dans votre devis." },
      { q: "Que se passe-t-il s'il pleut ?", a: "C'est justement le rôle de la couverture. Les conditions de montage et de solidité sont précisées dans le devis." },
      { q: "Peut-on installer sur n'importe quel sol ?", a: "Presque : dites-nous la nature du sol (terre, béton, sable) pour que le montage soit adapté." },
    ],
  },
  {
    slug: "logistique",
    title: "Logistique",
    quote: "Événements — Logistique",
    icon: "truck",
    image: "",
    tagline: "Le matériel arrive, s'installe et repart sans que vous ayez à y penser.",
    intro:
      "Transporter et installer du matériel le jour d'un événement est stressant. Nous nous en chargeons : transport, livraison, installation, coordination le jour J et reprise du matériel après la fête. Ce service peut être pris seul ou avec les autres services BM Events.",
    items: ["Transport du matériel", "Livraison et installation sur le lieu de l'événement", "Coordination le jour J", "Reprise du matériel après l'événement"],
    strengths: [
      { title: "Un coordinateur", text: "Une personne de l'équipe fait le lien entre les prestataires, l'horaire et vous le jour J." },
      { title: "À l'heure", text: "Le planning est fixé avec vous à l'avance : livraison, installation, tests, puis reprise." },
      { title: "Un seul interlocuteur", text: "Pas besoin de courir après plusieurs personnes : vous parlez à BM Events." },
    ],
    ideal: ["Tous les événements avec beaucoup de matériel", "Lieux difficiles d'accès", "Organisateurs qui n'ont pas le temps", "Entreprises et institutions"],
    prices: [["Transport en ville (par trajet)", "40 $"], ["Installation et reprise", "60 $"], ["Coordinateur le jour J", "50 $"]],
    fields: [
      { id: "services", label: "De quoi avez-vous besoin ?", type: "checks", options: ["Transport du matériel", "Installation", "Coordination le jour J", "Reprise après l'événement"] },
      { id: "from", label: "D'où part le matériel ?", type: "text", placeholder: "Adresse ou quartier de départ" },
      { id: "load", label: "Que faut-il transporter ?", type: "textarea", placeholder: "ex. 100 chaises, 10 tables, 2 baffles, une tente 10 × 10" },
      { id: "access", label: "Accès au lieu de l'événement", type: "select", options: ["Plain-pied, accès facile", "Étage ou escaliers", "Route difficile ou peu carrossable", "Je ne sais pas"] },
    ],
    steps: [
      { t: "Votre besoin", d: "Ce qu'il faut déplacer, d'où et vers où, et à quelle heure." },
      { t: "Devis et planning", d: "Prix et horaires de livraison, d'installation et de reprise." },
      { t: "Le jour J", d: "Transport, installation et présence d'un coordinateur." },
      { t: "Après l'événement", d: "Reprise du matériel, selon l'heure convenue." },
    ],
    faq: [
      { q: "Faut-il louer aussi votre matériel ?", a: "Non, la logistique peut être demandée seule. Elle est aussi proposée avec nos autres services." },
      { q: "Que se passe-t-il si l'événement finit tard ?", a: "L'heure de reprise est convenue à l'avance et inscrite dans le devis ; dites-nous à quelle heure l'événement doit se terminer." },
      { q: "Le lieu est loin de la ville, est-ce possible ?", a: "Dites-nous le lieu exact : le prix du transport dépend de la distance et de l'état de la route." },
      { q: "Qui est responsable du matériel pendant l'événement ?", a: "Les conditions sont écrites dans le devis. Pour le matériel BM, nous pouvons laisser un responsable sur place." },
    ],
  },
  {
    slug: "pack-sur-mesure",
    title: "Pack sur mesure",
    quote: "Événements — Pack complet",
    icon: "boxes",
    image: "",
    tagline: "Sono, décoration, mobilier et logistique réunis, avec un seul interlocuteur.",
    intro:
      "Vous ne voulez pas gérer cinq prestataires ? Le pack réunit les services dont vous avez besoin sous la responsabilité d'une seule équipe, avec un devis unique adapté à votre budget. Choisissez un niveau de départ, nous l'ajustons à votre événement.",
    items: ["Sonorisation, décoration et mobilier réunis", "Bâches et chapiteaux si votre événement est en plein air", "Logistique et coordination le jour J", "Un seul interlocuteur pour tout l'événement", "Tarif adapté à votre budget"],
    strengths: [
      { title: "Un seul devis", text: "Tout est réuni dans une proposition claire : vous voyez ce qui est compris et ce que cela coûte." },
      { title: "Un seul interlocuteur", text: "Vous parlez à une personne, du premier échange à la reprise du matériel." },
      { title: "Taillé pour votre budget", text: "Partez d'un pack, retirez ou ajoutez des éléments jusqu'à trouver l'équilibre." },
    ],
    ideal: ["Mariages et dots", "Grands anniversaires", "Fêtes d'entreprise", "Cérémonies importantes"],
    prices: [["Pack Essentiel (50 invités)", "à partir de 350 $"], ["Pack Confort (150 invités)", "à partir de 900 $"], ["Pack Prestige (300 invités)", "à partir de 1 800 $"]],
    photo: true,
    fields: [
      { id: "level", label: "Niveau de pack qui vous correspond", type: "select", options: ["Essentiel (environ 50 invités)", "Confort (environ 150 invités)", "Prestige (environ 300 invités)", "Je ne sais pas, conseillez-moi"] },
      { id: "services", label: "Quels services voulez-vous inclure ?", type: "checks", options: ["Sonorisation", "Décoration", "Mobilier (chaises et tables)", "Bâches et chapiteaux", "Logistique et coordination"] },
      { id: "priority", label: "Qu'est-ce qui compte le plus pour vous ?", type: "textarea", placeholder: "ex. une belle scène et un bon son ; le plus important est que les invités soient bien assis" },
    ],
    steps: [
      { t: "Votre événement", d: "Occasion, date, lieu, invités et budget approximatif." },
      { t: "Proposition de pack", d: "Un devis unique, que vous pouvez ajuster." },
      { t: "Préparation", d: "Nous planifions les livraisons et le montage avec vous." },
      { t: "Le jour J", d: "Une équipe sur place, puis la reprise de tout le matériel." },
    ],
    faq: [
      { q: "Le pack est-il moins cher que les services séparés ?", a: "Il est surtout plus simple : un seul devis et un seul interlocuteur. Le prix dépend de ce que vous retenez, il est détaillé dans la proposition." },
      { q: "Puis-je modifier un pack ?", a: "Oui, les packs sont des points de départ : on ajoute ou on retire des éléments." },
      { q: "À partir de combien d'invités ?", a: "Il n'y a pas de minimum strict : dites-nous le nombre d'invités et nous construirons la bonne proposition." },
      { q: "Comment réserver ma date ?", a: "Envoyez votre demande de devis : après votre accord sur la proposition, les conditions de réservation sont écrites dans le devis." },
    ],
  },
];

export const findEventService = (slug: string) => EVENT_SERVICES.find((s) => s.slug === slug);
