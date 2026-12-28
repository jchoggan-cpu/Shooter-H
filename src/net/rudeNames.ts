import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from 'obscenity';

/**
 * Online play only: names are the one thing people type that others see, and players are 9 and up, so a rude name
 * shows as "Player" (the lobby says why). Uses the `obscenity` package's English list, which also catches look-alike
 * spellings (numbers for letters, repeats), and s p a c e d out letters. Real names that happen to contain a rude word
 * are let through below: add to the list when a friend's name is refused. A net with holes, not a promise: rooms are
 * private, and the host can stop hosting.
 */
const REAL_NAMES = ['analise', 'analisa', 'analia', 'analy', 'dickson', 'dickens', 'dickinson', 'cockburn', 'hancock', 'babcock', 'hitchcock', 'cassandra', 'cassidy', 'lipshitz', 'scunthorpe'];
const list = englishDataset.build();
const matcher = new RegExpMatcher({
  ...list,
  ...englishRecommendedTransformers,
  whitelistedTerms: [...(list.whitelistedTerms ?? []), ...REAL_NAMES],
});
const SPACED = /^\S(?:[\s._*-]+\S){2,}$/;

export const isRude = (name: string): boolean => matcher.hasMatch(name) || (SPACED.test(name) && matcher.hasMatch(name.replace(/[\s._*-]/g, '')));
