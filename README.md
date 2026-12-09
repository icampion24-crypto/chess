# Boardcraft

An original chess-learning site with short interactive lessons and a board for local or online games. Online play uses a Node.js and Socket.IO server to validate moves and synchronize clocks.

## Preview

This static screenshot shows the learning screen directly in GitHub; you do not need to deploy or run the app to view it.

![Boardcraft chess-learning screen](./boardcraft-preview.png)

## Run locally

Install Node.js, then run:

```sh
npm install
npm run dev
```

Open the Vite URL printed in the terminal (usually `http://localhost:5173`). The development server starts the multiplayer backend on port `3000` as well. Choose **Play both sides** on the home screen to start a local game, or open **Play chess** to configure time controls or choose **Online multiplayer** to create a room, join with a room code, or find a matchmaking opponent.

To run the production build locally:

```sh
npm run build
npm start
```

The app is served at `http://localhost:3000`. To run the tests, use `npm test`.

## Time controls

Preset clocks: 3+0, 10+0, 15+5, 10+1, 10-second starting clock, 1+0, 1+1, and 3+2. Custom clocks accept a starting time, an increment added after each move, and a delay at the start of each turn before the clock begins to run.

Matchmaking pairs players who selected the same starting time, increment, and delay. For room-code games, the room creator's time control applies.

## Play on GitHub Pages

The local game runs entirely in your browser and can be published on GitHub Pages. To enable it, open the repository's **Settings → Pages**, set the build and deployment source to **GitHub Actions**, and push to `main` (or manually run the **Deploy to GitHub Pages** workflow). The site will be available at `https://OWNER.github.io/REPOSITORY/`. Choose **Play both sides** to start a local game. Online multiplayer is unavailable on Pages because it cannot run the Socket.IO server.

## Deploy online multiplayer

For online multiplayer, deploy this repository to a Node.js host that supports long-lived WebSocket connections (for example, a Node web service on Render or Railway):

1. Connect the repository to the host.
2. Set the build command to `npm install && npm run build`.
3. Set the start command to `npm start`.
4. Use the host's generated HTTPS URL to share the game with other players.

The server reads the hosting provider's `PORT` environment variable and serves the built client and Socket.IO endpoint from the same origin. The local two-player mode does not require another player to connect.
