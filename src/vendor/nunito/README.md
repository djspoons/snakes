# Nunito

[`nunito.woff2`](nunito.woff2) is the rounded typeface every word and number in the game uses, on every device
([issue 311](https://github.com/djspoons/snakes/issues/311)). It is Nunito by The Nunito Project Authors
([googlefonts/nunito](https://github.com/googlefonts/nunito)), under the SIL Open Font License 1.1
([`LICENSES/OFL-1.1.txt`](../../../LICENSES/OFL-1.1.txt)).

It is the variable font (every weight from 200 to 1000) with only the Latin letters, as `@fontsource-variable/nunito`
6.0.1 ships it (`files/nunito-latin-wght-normal.woff2`), copied unchanged. The build puts it in each version's folder,
so the service worker keeps it for offline play.

To update it, copy the newer file over this one, change the version above, and run `npm run screens` and
`node scripts/offline-check.mjs`.
