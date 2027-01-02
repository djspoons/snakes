# Published prototypes

This branch is what GitHub Pages serves: https://djspoons.github.io/snakes/

- One folder per throwaway prototype: `<prototype-name>/index.html` → `https://djspoons.github.io/snakes/<prototype-name>/`
- Prototype source lives on the session branch that built it; this branch only holds the files to serve.
- Add the prototype to the list in `prototypes/index.html` when you publish it. The root `index.html` holds only the link to play the game.
- Prefix `localStorage` keys with the prototype name: every prototype shares one origin.
- A prototype with versions (`round-loop/`) has a launcher `index.html` that never changes, a `latest.json` naming the newest version, and one `v<N>/` folder per version. Publishing adds a folder and updates `latest.json`; never change or delete an old folder.
