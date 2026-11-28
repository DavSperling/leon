import type { CatalogEntry } from '../types';

// Partie publique, lue par l'interface : pas de code serveur ici.
export const whatsappCatalog: CatalogEntry = {
  id: 'whatsapp',
  fields: [],
  keyHelp: 'WhatsApp ne se branche que par le bouton.',
  oauthHelp:
    'Meta vous demande de choisir votre compte WhatsApp Business et son numéro. Leon lit les messages que ce numéro reçoit et envoie à partir de maintenant, et jusqu’à 6 mois d’historique si le numéro est sur l’appli WhatsApp Business (à accepter sur votre téléphone). Leon n’envoie jamais rien.',
  keyAccepted: false,
  docsUrl:
    'https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview',
  triedForReal: false,
  warning: 'Numéro WhatsApp Business seulement, pas un WhatsApp personnel',
  en: {
    fields: {},
    keyHelp: 'WhatsApp can only be connected with the button.',
    oauthHelp:
      'Meta asks you to choose your WhatsApp Business account and its number. Leon reads the messages this number receives and sends from now on, and up to 6 months of history if the number is on the WhatsApp Business app (to accept on your phone). Leon never sends anything.',
    warning: 'WhatsApp Business numbers only, not a personal WhatsApp',
  },
};
