import { describe, expect, it } from 'vitest';
import { typedHost } from './preview';

describe('typedHost : le site en cours de saisie, pour le dessin', () => {
  it('rend l’hôte d’un site, avec ou sans https, avec ou sans chemin', () => {
    expect(typedHost('exemple.fr')).toBe('exemple.fr');
    expect(typedHost('  https://www.Exemple.fr/a-propos ')).toBe('www.exemple.fr');
    expect(typedHost('http://exemple.co.uk?x=1')).toBe('exemple.co.uk');
  });

  it('rend null tant que ce n’est pas un site', () => {
    for (const value of ['', 'exemple', 'exemple.', 'mon site.fr', 'localhost', '192.168.1.1'])
      expect(typedHost(value), value).toBeNull();
  });
});
