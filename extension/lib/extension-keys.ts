// La clé publique (base64 du DER, une ligne) que porte le champ `key` du manifeste Chrome de développement : elle
// fixe l'identifiant de l'extension non empaquetée, donc son retour chromiumapp.org (X2, X3). Tirée une fois le 27/11
// par openssl ; la clé privée n'a pas été gardée, le chargement non empaqueté n'en a pas besoin.
// src/test/contracts/extension-id.test.ts vérifie qu'elle donne EXTENSION_IDS.chrome.dev.
export const DEV_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsWDAFGUOH0BoTqW4uEfZMgXCj0GkxPga8HJHH+Ziy6PX/i4NcH3ItZoMJz3PidGmyFKQvaH6MYs1Ax82KZP/5I2lh7NvFFiUVkywTZqf19YJD5i4JwA7J4B+Ye0YXTy3PdlSnC9NZCix9cvYtomW/r3QMtoaauhCL9oExBR1hwKtvRMKU1DJvhhykKY+prvcHEIwWpXTukmwo9hqKonOdut8AtfE0budq48IFEXmdV4XtVywoF+gmnoncwc2czMY/iOeBDDYhyR3iubjaKEoophAaYJTueloG/7EkLNl9KHJxgwN7Ezm8jwPiEn37+bY/urp52vqUaCS86pYP9XSSQIDAQAB';

// La clé publique de l'article du Chrome Web Store : elle donne à une construction non empaquetée pour leonmemory.com
// l'identifiant du Store (EXTENSION_IDS.chrome.store). null tant que l'article n'existe pas (geste 9) ; elle se
// remplit en même temps que EXTENSION_IDS.chrome.store, et src/test/contracts/extension-id.test.ts vérifie qu'elle le
// donne.
export const STORE_PUBLIC_KEY: string | null = null;
