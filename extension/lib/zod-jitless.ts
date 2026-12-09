import { z } from 'zod';

// Sans jitless, Zod essaie new Function("") à la construction d'un schéma d'objet : sous la CSP de claude.ai et de
// chatgpt.com, l'essai est signalé comme une violation, à chaque chargement et avant tout accord. Premier import de
// chaque point d'entrée, avant tout schéma.
z.config({ jitless: true });
