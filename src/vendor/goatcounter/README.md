# GoatCounter's count.js

[`count.js`](count.js) is GoatCounter's counting script, copied unchanged from
[arp242/goatcounter](https://github.com/arp242/goatcounter/blob/c031008a8d28c85b36708824f23b28957e7ed262/public/count.js)
at commit `c031008` (2026-09-28). It is © Martin Tournoij, under the ISC License
([`LICENSES/ISC.txt`](../../../LICENSES/ISC.txt)); the rest of GoatCounter is under the EUPL and isn't used here.

The game bundles it, so nothing loads from GoatCounter's servers, and `src/app/counts.js` decides when to count and
what goes with each Count (spec section 16, [issue 120](https://github.com/djspoons/snakes/issues/120)).

To update it, copy the newer `public/count.js` over this one, change the commit above, and check that
`window.goatcounter.get_data`, `count()`, `filter()`, `no_onload`, `endpoint` and `no_session` still work as
`src/app/counts.js` expects. Then run `node scripts/game-check.mjs`.
