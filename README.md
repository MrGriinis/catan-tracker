# Catan Tracker

A local browser app that watches dice through a fixed camera, records each throw once, and calculates statistics and resource production for a physical Catan game. Everything runs on your computer: no accounts, no network calls and no dependencies.

## In-game photo updates in 0.6.0

Choose Board → Update from photo. Match the four saved corners, then choose Compare builds. The tracker suggests additions and same-owner city upgrades. Tap a change to inspect it or Revert to exclude it. Use the map to correct an owner, remove a piece with Empty, or adjust knights manually. For a move, clear the old site and set the new one. Check knight strength and activation. Apply changes records one undoable event for future rolls. Terrain, robber location and previous production stay unchanged.

## Photo setup in 0.5.0

Choose New game, set the player count and colours and attach a board photo. Choose Review photo. The tracker processes the image in this browser and stores only the reviewed layout and pieces. You can also load a photo from Board → Layout and then save the draft.

1. Include the whole island in good light. Shoot from above when possible with all builds visible.
2. Find opposite rows of three land tiles. Tap the centres of their four end tiles clockwise as in the diagram. Check the grid overlay and use Undo tap if needed.
3. Choose Read board. Verify every suggestion against the tile crops. Correct terrain and token values with the menus. The missing and extra counts assume a standard tile supply. Blank tokens must be filled unless the tile is desert.
4. Choose Review builds. Tap an intersection or switch to Roads and tap an edge midpoint. Check the enlarged crop, select the owner and piece type, or choose empty to remove a suggestion. Tap empty dots to add missed builds. In Cities & Knights, set strength and activation manually. Guessed knights start inactive at strength 1.
5. Choose Use board & pieces. In an existing game, Replace builds stages a replacement including active strength until Save layout. Tiles only keeps existing builds.

This experimental reader uses perspective mapping, relative tile colours and rotated type templates. It assumes the standard terrain quantities for 19 or 30 tiles. Glare, camera angle, different artwork or covered numbers can cause mistakes. Amber indicates low confidence, not every possible error.

## Six players and Cities & Knights (0.3.0)

Choose the rules and 3–6 players under New game. Five and six seats use a 30-hex board. Enter players clockwise, starting with the first roller. The dashboard identifies the paired player three seats ahead. Only the roller records dice. Existing saves retain base rules.

For Cities & Knights, match the board and place each starting settlement and city (place a settlement and upgrade it). On Players, enter total active knight strength, improvements, walls and revealed card points. Choose the next metropolis and first pillage location using the intersection IDs on the board. The first available city is the default.

The first numerical die (red or blue substitute) determines progress draws. The seventh ship resolves the attack before production, resets active strength and enables the robber. Tied defenders choose their cards at the table. The dashboard shows commodity production and a 13-point target. Corrections and undo replay these events.

This is a physical game companion. Track individual knight movement and promotions, card hands, progress card effects, trades, purchases and special abilities at the table. Enter any resulting changes manually. The simulator still supplies only two dice.

## Dice sets

Choose **Dice set** above the camera controls. This preference stays in the browser. The simulator always uses two white dice.

- **Two white dice** uses the original light dice reader.
- **Blue or red + yellow** records blue or red as die 1 and yellow as die 2, regardless of position.
- **Cities & Knights** requires the coloured pair and a white event die. A dark symbol indicates a ship. Blue, green and yellow ink indicate politics, science and trade. Only the two numerical dice contribute to the total.

Use a neutral matte surface, overhead lighting and a tight dice area. The event reader uses ink colour and coverage, so unrelated markings or visible side faces can cause errors. One real ship photo and synthetic examples have been checked. Validate live throws before relying on the results.

Choose the event when entering a roll manually. Edit a recorded event in roll history. The Dice tab counts faces by colour, shows event frequencies and resets barbarian progress every seven ships. Select the expansion rules at game creation to change production.

## Run it

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm start
```

Then open http://localhost:5173 in Chrome or Edge. Browsers only allow camera access on `localhost` or HTTPS, so opening `index.html` directly won't work.

```bash
npm test
```

To try it without a camera, choose **Simulated camera** as the source. Those rolls are tagged `simulated`, so play them in a separate game from real ones.

## Player dashboard

Click **Player dashboard** on the tracker, or open http://localhost:5173/dashboard.html, and put that window on a screen everyone can see. It's read-only and shows whose turn it is, the latest roll and what it produced, each player's score and production, the board, and dice stats.

It updates instantly and follows whichever game the tracker has open. Keep the tracker visible: use a separate window, not a tab in front of the tracker, because browsers slow down hidden tabs and throw detection would lag.

The large resource numbers on each player card are what the latest roll gave that player, and the small totals beneath them cover the whole game. A dash means the roll gave nothing of that resource.

### On phones and tablets

Start the app in sharing mode instead of `npm start`:

```bash
npm run share
```

The tracker's top bar then shows an address such as `http://192.168.0.20:5173`. Players on the same Wi-Fi open that address in their browser. Hover over it on the tracker to see other addresses to try if it doesn't connect.

| Topic | How it works |
|---|---|
| What other devices can do | View the dashboard only. They can't open the tracker or change the game |
| Who can see the game | Anyone on the same network who knows the address: player names, rolls and the board. There is no password, so use it on your home network, not public Wi-Fi |
| Running the tracker | Open it on the host computer at `http://localhost:5173`, or it will be treated as another device. Keep it open, because it's what sends updates |
| Lost connection | Devices reconnect by themselves. Until then they keep the last update and show a warning that it may be out of date |

If a device can't connect:
- **Windows Firewall:** allow Node.js on private networks when prompted.
- **Network type:** the host's Wi-Fi must be set to a private network in Windows, not public.
- **Guest Wi-Fi:** many guest networks block devices from reaching each other.

A phone's screen may turn off during play, because the page can't keep it awake. It catches up when it wakes.

### Online, through GitHub Pages and Firebase

The hosted version needs no server, and its HTTPS address lets a phone act as the camera. Click **Share with players** on the tracker, sign in with Google, and send the player link.

| Topic | How it works |
|---|---|
| What goes online | Only the shared game's data: its name, player names, rolls, board and buildings. Video never leaves the device |
| When it goes online | Only after you click **Share with players**, separately for each game |
| Who can view | Anyone with the player link, without an account. Treat it like a private invite |
| Who can change it | Only the Google account that shared it, enforced by `firestore.rules` |
| Removing it | **Stop sharing** deletes the game online and turns the link off. Your copy in the browser stays |
| Without internet | The tracker keeps recording in the browser and sends the latest game when it can. Players see a warning that their screen may be out of date |

To use your own Firebase project, fill in `src/sync/firebaseConfig.js` and publish `firestore.rules` in the Firebase console. With no settings there, the app makes no network requests.

## Camera setup

| Setting | What to do | Why |
|---|---|---|
| Mounting | Use a stand, not your hand | A handheld camera can work, but steadiness makes results more reliable |
| Angle | Point the camera as straight down as you can | A tilted view works, but straight down is the most reliable |
| Surface | Use anything clearly darker than the dice | Mid-tone wood has worked. On a very pale table every throw is rejected |
| Dice | Match the Dice set selector | Use contrasting pips and similarly sized dice |
| Dice area | Click **Set dice area** and drag around the tray | Keeps out white game pieces, cards and hands |
| Size | Aim for dice at least 25 pixels wide on the video | Tested down to 18 px, but real sensors are noisier |
| App window | Keep the tab visible | Browsers slow down background tabs, which delays detection |

With **Show what the reader sees** turned on, the video shows an outline, pip dots and value for each die. Amber means the die was found but couldn't be read.

## Checking a missed throw (0.2.1)

Tap **Check dice** while the camera is running to retry a stationary throw. This uses the normal stability and duplicate checks. If no dice are found, an explicit check also shows the failed frame. Automatic detection stays quiet on empty trays. For a wrong but stable result, use **Edit** in roll history.

## How throws are detected

`WAITING → MOVEMENT → SETTLING → CONFIRMED → WAITING`

| Situation | Result |
|---|---|
| Dice stay at rest for any length of time | One roll, with no duplicates |
| New throw with the same result, dice land elsewhere | A second roll |
| Hand or shadow passes, dice don't move | Ignored |
| Dice already on the table at startup | Not recorded |
| Dice picked up, table empty | No record and no alert |
| Dice nudged more than half a die's width | **Counted as a new roll.** Void it if that was wrong |
| Reading doesn't settle within about 3 seconds | No record. An alert shows the frame so you can enter the result by hand |

## Architecture

```
src/vision/   Pixels to throws. No game knowledge.
  dice.js         Finds dice, counts pips and scores confidence
  motion.js       Frame differencing
  rollDetector.js The state machine, with no pixel access
  pipeline.js     Browser glue: video to the modules above
  synth.js        Synthetic frames with known answers
  simCamera.js    Fake camera using the same video path

src/game/     Events to state. No camera knowledge.
  board.js    19 or 30 hexes with stable ids
  rules.js    Placement rules, production, longest road, awards
  engine.js   replay(events) builds the entire game state
  stats.js    Dice statistics and CSV export
  store.js    Append-only event storage

src/ui/       HTML and SVG rendering
src/main.js   Tracker page wiring
src/dashboard.js  Player dashboard: read-only view of the same event log
```

The event log is the only source of truth, and state is always `replay(events)`:

- **Corrections and undo are new events.** Nothing is erased, and voiding a void restores the original.
- **Production is derived, not stored.** Correcting an old roll recalculates everything after it.
- **Every event records its origin:** `camera`, `manual` or `simulated`.
- **Replay re-checks the rules.** If an undo invalidates a later event, such as a city whose settlement was voided, that event is flagged on the Timeline.

Reviewed pieces are saved together in BoardConfigured. Undo restores the previous layout and builds.

## Validate on real dice

1. Set up the camera as above and start a new game named something like "Camera test".
2. Throw the dice at least 100 times, checking each recorded value against the table. Click **Edit** on any wrong roll and **Void** on any false one. Add any missed throw by hand.
3. Read the result in the line under the **Roll history** heading: rolls kept, corrected and voided. Also count the missed throws, because that line doesn't include them.
4. Repeat under the lighting you actually play in, and with your own dice.

To test repeatably, record a video of real throws and choose **Video file…** as the source. **Frame** on a history row shows what the camera saw for that roll (current session only).

If the results are poor, use **Tuning**: raise the movement threshold if vibration or flicker triggers false throws, and raise stable frames if wrong values get confirmed.

## Not in this version

- **Piece recognition.** Colour and shape estimates can confuse cities, settlements and knights or miss roads along the coast. Check each owner and position. Robber moves are manual.
- **Card inventories.** Trades, spending, steals and discards aren't tracked, so the app shows resources *produced*, never cards *held*.
- **Bank shortages.** The rule is implemented and tested, but it isn't applied because the bank's stock is unknown. Totals show what the dice entitled players to.
- **Starting resources** from the second settlement are not counted.
- **Hidden victory-point cards** are excluded from Visible VP.
- **Harbours and other expansions.**

Inferred turns assume one roll per turn in seating order. Add a missed throw straight away: rolls are kept in the order they were recorded, so any rolls made before you add it are credited to the wrong player.

Games are stored in this browser's local storage. Export JSON to keep a backup, because clearing site data deletes them.
