# Getting started on Windows (first time)

This guide assumes no coding experience. You only do steps 1 and 2 once.

## 1. Install Node.js (once)

Node.js is the program that runs the game's development tools. Version 22 (22.21 or newer) or 24 (24.5 or newer) works (the project is tested on
22.22.0 and 24.19.0). **Already have one?** Check first: open a Command Prompt (step 3 just below explains how) and type
`node --version`. If it prints `v22.21` or newer, or `v24.5` or newer, skip to section 2.

1. Download the installer: https://nodejs.org/dist/v22.22.0/node-v22.22.0-x64.msi
2. Double-click the downloaded file and click **Next** through the installer, keeping the defaults.
   If it asks about "Tools for native modules", leave that box **unticked**; this project doesn't need it.
3. Check it worked: press the **Windows key**, type `cmd`, press **Enter**. A black window opens
   (the *Command Prompt*). Type the line below and press Enter:

   ```
   node --version
   ```

   It should print `v22.22.0`. If it says "not recognized", close the window, open a new one and try again
   (or restart the computer once).


## 2. Get the game's code (once)

1. Download the code as a ZIP (this link always gives the newest version of the Splat Squad work):
   https://github.com/jchoggan-cpu/Shooter-H/archive/refs/heads/claude/project-thread-51pwl3.zip
   Your browser saves a file called `Shooter-H-claude-project-thread-51pwl3.zip`, usually in your **Downloads** folder.
2. Right-click the ZIP, choose **Extract All…**, and extract it somewhere easy, for example
   `C:\Users\<you>\2018.10.28 - games\`. You'll get a folder called `Shooter-H-claude-project-thread-51pwl3`
   (sometimes Windows puts it one level deeper, inside another folder with the same name; open folders until you
   see `package.json`).
3. Downloading a newer version later? Delete the old `Shooter-H-claude-project-thread-51pwl3` folder first (or
   extract the new ZIP somewhere else), then repeat steps 1 and 2 and section 4 below.

## 3. Open a Command Prompt *inside* the game folder

The commands must run inside the folder that contains `package.json`.

1. Open the extracted folder in File Explorer until you can see `package.json`, `index.html`, `src`, and so on.
2. Click the **address bar** at the top of File Explorer (where the folder path is shown), type `cmd`, and
   press **Enter**. A Command Prompt opens already inside that folder.

Use **Command Prompt**, not PowerShell: PowerShell sometimes blocks `npm` with a "running scripts is disabled"
error.

## 4. Install the game's libraries

In that Command Prompt, type:

```
npm ci
```

This downloads the exact libraries the game uses into a `node_modules` folder. It takes a minute or two and
only needs repeating when you download a new version of the code.

## 5. Start the game

```
npm run dev
```

After a few seconds it prints a line like `Local: http://localhost:5173/`. Open that address in Chrome or
Edge. Pick a mode: **Team Splat** (Pink against Teal with paint-bots; first team to 25 paint-outs, or the higher
score after 5 minutes), **Capture the Flag** (see below), **Free-for-All** (everyone for themselves, see below) or **Practice** (balloons and practice buddies on Mountain
Pass, Training Ground, Rainbow Park and Starlight Mall). The game remembers the mode you picked last. Pick a
character: click the names to see each one turn round in the preview, with bars for size, speed, jump, how sturdy
they are, how much paint they carry and how fast they fire, and their special skill. Then pick a
map (Team Splat, Capture the Flag and Free-for-All work on every map; Practice only on the maps with balloons), and for Team Splat and Capture the Flag the team size (for Free-for-All how many players: 4, 6 or 8), how tricky the paint-bots are, and how many splats paint you out
(2 "Dad mode", 3, or 4 "Kid mode"). Then click **Play**. The controls:

- **W A S D**: move (forward, left, back, right)
- **Mouse**: look around
- **Left click**: shoot paint (hold it to keep shooting)
- **R**: refill the paint tank (it also refills by itself when it runs out)
- **Space**: jump
- **Shift**: sprint (hold it while moving forward)
- **C**: crouch (hold it)
- **E**: use your character's skill (for example Whiskers' pounce or Big Bonk's ground stomp); the badge above the
  paint meter counts down until you can use it again
- **V**: switch between first person (through the eyes) and third person (camera behind your character)
- **Esc**: get your mouse back (in a round this pauses it: click **Resume** to carry on)

Gear: everyone starts with the **Paint Popper**, which never runs out; every 8th ball is a sparkly **Lucky Glob** that
splashes a little (watch the star charm grow when the next one is lucky). Glowing pads around the arena hold toy gear:
walk over one to pick it up. When someone is painted out, the gear they found falls to the floor for anyone to
grab.

- **1** / **2** or the **mouse wheel**: switch between the Paint Popper and the blaster you picked up
- **Q**: back to the blaster you used last
- **G** or **right click**: throw a water balloon, drop a sneaky splat mine or open a pop-up paint shield
- **F**: swap what you carry for the item you are standing on

The gear card at the bottom of the screen shows what you have and how much paint or how many uses are left.

**Capture the Flag** (Pink against Teal with paint-bots, no extra buttons: everything happens by walking into things):

- Each team has a flag standing on a glowing pad at its base. A beam of light shows where it is.
- **Grab** the other team's flag by walking into it. It goes on your back, and you walk a little slower.
- **Capture** it by carrying it to your own pad while your own flag is at home. Your team gets a point. The first
  team to 3 captures wins, or the team with more captures after 5 minutes ("It's a tie!" when it's level).
- If your own flag has been taken, you can't capture: get it back first!
- Painted out while carrying? You drop the flag where you were. Walk into **your own** dropped flag to send it home
  straight away, or walk into the **other team's** dropped flag to pick it up again. A dropped flag nobody touches
  goes home by itself after 20 seconds (the ring round it counts down).
- Paint-outs don't score points in this mode, but they stop the flag carrier!
- Under the clock it says which game it is. Under the score the flag badges show where each flag is: home, who has
  it, or dropped (and how many seconds until it goes home). On a phone or tablet a badge shows up only while a flag
  is away from home (the little flag in each score shows the rest). An arrow round the middle of the screen points
  where to go next: the other team's flag, home when you carry it, or your own flag when it's lying dropped.
- At the end there are prizes for the **Flag Hero** (most captures) and the **Best Defender** (most flags returned
  and flag carriers stopped).

You can play Capture the Flag on one computer, phone or tablet, or all together on home Wi-Fi (section 7: the
host picks it in the lobby).

**Free-for-All** (no teams: everyone is on their own, the paint-bots too):

- Everyone gets their own paint colour (pink, teal, yellow, purple, orange, blue, lime or white). Your splats, your
  name tag and your place on the scoreboard are all in your colour, so you can see who splatted whom.
- Paint someone out to score **1 point**. The first to **10 points** wins, or whoever has the most after 5 minutes.
  If two or more are level at the top it's a tie ("It's a tie between Ana and Pip!").
- When you come back after being painted out, you start at the spot farthest from everyone else.
- Your toys work against everyone else: mines pop on anyone but you, your shield stops everyone else's paint, and a
  stomp knocks anyone near you.
- At the top of the screen the left badge shows **you** (your place and points, like "2nd · 4 pts") and the right
  badge shows who is in the lead (or who is right behind you when you are leading). On a computer a small list below
  shows the top 3 and you.
- At the end the podium shows 1st, 2nd and 3rd in their colours, then everyone else, with prizes for **Most
  Paint-Outs**, **Most Paint Spread** and the **Best Dodger** (painted out the fewest times).

Free-for-All works on one device (pick 4, 6 or 8 players: paint-bots fill the rest) and on home Wi-Fi (section 7:
everyone gets their own place, and paint-bots fill up to the number of players the host picked, up to 8).

**Leave the Command Prompt open while you play**: closing it stops the game. To stop it on purpose, click the
Command Prompt and press **Ctrl + C**.

## 6. Play on iPhone or iPad (touch controls)

Splat Squad has touch controls for phones and tablets: they switch on by themselves on a phone or iPad (an iPad with
a trackpad or keyboard case too). To play **together** in one game, see section 7. To try the touch controls on
your own, open the game that runs on your PC:

1. The phone or iPad must be on the **same Wi-Fi** as the PC.
2. On the PC, start the game with this command instead of `npm run dev` (it lets other devices on your Wi-Fi in):

   ```
   npm run dev:lan
   ```

   It prints two addresses. Use the one after **Network:**, for example `http://192.168.1.23:5173/`.
3. The first time, Windows may ask whether Node.js may use the network: tick **Private networks** and click
   **Allow**. (If you clicked Cancel by mistake, search the Start menu for "Allow an app through Windows Firewall"
   and tick **Private** for Node.js.)
4. On the iPhone or iPad, open **Safari** and type that address exactly, including `http://` and `:5173`.
5. Tip: tap the **Share** button, then **Add to Home Screen**, to get a Splat Squad icon. You can play in
   portrait or landscape and turn the device at any time.

The touch controls come in three kinds: pick one under **Controls** in **Settings** (or on the pause screen
during a round). The phone remembers it.

- **Tilt** (the default): tilt the phone to move, drag anywhere to look, and in every round with paint-bots (Team
  Splat, Capture the Flag, Free-for-All; not Practice) paint shoots by itself (auto-splat). Until tilting works (while the phone asks for permission, or before its first reading), your
  left thumb moves you like in Thumbs. Its buttons: Splat!, Jump, the star (skill), Extra, Switch, View (camera behind
  / your eyes), Centre and II; there is no Crouch or Refill button (the tank refills by itself when it runs dry):
  pick Thumbs if you want those.
  Tilt only works on the **secure address** (`https://...`) that `npm run host` shows (section 7); on the
  `npm run dev:lan` address the game says "Tilt needs the secure address" and uses Thumbs instead.
- **Thumbs**: the stick and drag-to-look described below, with auto-splat and a smaller Splat! button.
- **Classic**: the stick and drag-to-look, no auto-splat (you press Splat! yourself).

**Auto-splat** (On / Off, under Controls, for Tilt and Thumbs; **in every round, not in Practice**, where you press
Splat! yourself): while the dot in the middle of the screen is on a player or paint-bot from the other team (in
Free-for-All: anyone else) that you can see and reach, your blaster shoots by itself. It never shoots
at your own team, at someone painted out or behind a shield, or at walls.

The Thumbs and Classic controls:

- **Move**: put your left thumb down anywhere on the left side and slide it (a little stick appears under your thumb).
  Push all the way to the edge to run.
- **Look**: drag your right thumb anywhere on the right side that isn't a button.
- **Splat!** (the big pink button): hold it to keep shooting paint. You can slide your thumb on it to aim at the
  same time (a little slower than a look drag, so you can fine-tune while shooting). For the Long Drip, hold to
  charge and let go to shoot.
- **Jump** is right next to Splat!. The **star** button is your character's skill (it shows the seconds while it
  recharges). **Extra** throws a water balloon, drops a mine or opens a shield. **Switch** changes blaster.
  **Crouch** stays on until you tap it again. **Refill** refills the paint. **Behind** puts the camera behind your
  character (**Eyes** puts it back). **Swap** pops up when you stand on a piece of gear. **II** (top left) pauses;
  on an iPad with a keyboard, **Esc** pauses too.

Good to know:

- **No sound on iPhone?** Tap the screen once (sound can only start after a tap), and check the ring/silent switch on
  the side of the phone: with it on silent, Safari plays no game sounds.
- Phones get a lighter graphics setting automatically, and it gets lighter still if the game runs slowly. You can
  choose one yourself by adding `?quality=high`, `?quality=medium` or `?quality=low` to the address (for example
  `http://192.168.1.23:5173/?quality=low`).
- **Settings** (on the title) has a **Touch controls** choice: **Auto** (the default), **On** or **Off**. The game remembers it
  on that device. On **Auto**, a touch-screen laptop switches to touch controls the moment you touch the screen and
  back to mouse controls when you click with the mouse; a phone or iPad starts with touch controls. For a one-off
  try you can also add `?touch` (on) or `?touch=0` (off) to the address.
- Only use `npm run dev:lan` at home: it lets any device on your Wi-Fi open the game while it runs. Close the Command
  Prompt (or press **Ctrl + C**) when you're done.

## 7. Play together on home Wi-Fi

Phones and tablets use the **secure address** (it starts with `https://` and ends with `:4443`): it lets them move
by tilting. The computer that hosts uses `http://localhost:4173/` as before.

Everyone in the house in one round of Team Splat, Capture the Flag or Free-for-All: the PC hosts, and each phone, iPad or other computer joins with
Safari (or Chrome / Edge). Paint-bots fill any empty places. Up to 8 people.

**Once:** do sections 1 to 4 (install Node.js, get the code, open a Command Prompt in the game folder, `npm ci`).

**Every time:**

1. In the Command Prompt (inside the game folder), type:

   ```
   npm run host
   ```

   The first time (and after you download a new version) it builds the game first, which takes a minute or two.
   Then it prints the secure address for the phones, for example `https://192.168.1.23:4443/`, and a square QR
   code. (The very first time it also says "Made a new certificate": the PC made its own security certificate for
   the game and keeps it in a `.splat-squad` folder in your user folder, so a new download of the game uses the same
   one.)
2. **The first time only**, a **Windows Security Alert** window pops up saying Windows Defender Firewall has blocked
   some features of **Node.js JavaScript Runtime**. It asks which networks Node.js may use. Tick **Private networks, such as my home or
   work network** and make sure **Public networks** is **not** ticked, then click **Allow access**. (Private means
   your home Wi-Fi; public means cafés and airports, where you don't want other people reaching your PC.) If you
   clicked Cancel by mistake, see "When something goes wrong" below.
3. On the PC, open Chrome or Edge at **http://localhost:4173/** and click **Host a game**. The lobby shows the
   address big, with the QR code again, and everyone who joins.
4. **Before the phones join**, decide whether the PC plays too. **Play on this computer too** (ticked at first)
   means the PC is a player as well. Untick it if you only want to run the game from the PC and play on your
   phone: the PC then takes no place, shows the round from above or follows a player (arrow keys switch who), and
   your phone can use your own name. (If a phone already joined with the PC's name, it gets a number, "Casey 2";
   unticking gives it the plain name back, and anyone can change their name in the lobby on their phone.)
5. On each iPhone or iPad: make sure it is on the **same Wi-Fi** as the PC. Then either:
   - open the **Camera** app and point it at the QR code, and tap the yellow link that appears: the game opens
     straight on the join form; or
   - open **Safari**, type the address exactly as shown, `https://` included (for example
     `https://192.168.1.23:4443`), and on the start screen tap **Join a game**.

   **The first time on each phone, it warns you.** That is expected: the certificate was made by your own PC, not
   by a company the phone knows. It is safe to carry on for the game's address on your home Wi-Fi:
   - **iPhone / iPad (Safari):** the page says **This Connection Is Not Private**. Tap **Show Details**, then the
     **visit this website** link at the bottom, then **Visit Website** in the box that pops up.
   - **Android (Chrome, for example a Surface Duo):** the page says **Your connection is not private**. Tap
     **Advanced**, then **Proceed to 192.168.1.23 (unsafe)**.

   The phone remembers this for that address. It asks again only if the PC made a new certificate (the Command
   Prompt then says "Made a new certificate", for example when the PC's Wi-Fi address changed).

   Type a name (the device remembers it), pick a character and tap **Join**. Another computer does the same in its
   browser (it can use either address).

   **Allow tilting (iPhone and iPad).** With the **Tilt** controls, the first tap on **Join**, **Tap to get ready**
   or **Play** shows "**...would like to access Motion & Orientation**": tap **Allow** (until then your left thumb
   moves you). If the question didn't come up, tap **Tilt on** (bottom right) during the round. If you tap Don't
   Allow, the game uses Thumbs for this visit (your Controls choice stays Tilt); to be asked again, close Safari
   completely (swipe it away in the app switcher) and open the game again. Android phones don't ask.
6. On the PC, choose the game, **Team Splat**, **Capture the Flag** or **Free-for-All** (the PC remembers it for next
   time; every phone shows which one it is while it waits), then the map, the team size (Free-for-All: how many
   players, 4, 6 or 8) and the paint-bots. Names go to Pink or Teal by themselves: tap a name
   to move it to the other team (or **Balance teams**). In Free-for-All there are no teams: the lobby lists everyone
   with the colour they will play in. Each person has their own "splats to paint you out": 2 (Dad
   mode), 3, or 4 (Kid mode). Press **Play**.
7. Everyone sees **Get ready!** and a 3-2-1 countdown, then the round starts on every screen at once. Click (or tap
   **Tap to get ready**) to take the controls.

During the round:

- **Tilt to move** (Tilt controls): hold the phone however is comfortable when the round starts or you come back
  from Pause (sitting up, lying on the couch): that angle counts as standing still. Tip the top edge away from you to walk forward, towards you to
  back up, tip it left or right to step sideways; tip further forward to run. Turning the phone between portrait and
  landscape is fine: wait half a second and the new angle counts as still. If you shift how you hold it, tap
  **Centre** (bottom right) or quickly **double-tap an empty spot**: the angle you hold it at now counts as still.
  Drag anywhere that isn't a button to look round. The small circle at the bottom left shows which way you are
  tilting.
- **Change the controls** on the pause screen (**II**): Tilt, Thumbs or Classic, and Auto-splat On / Off.

- **Anyone can pause**: Esc on a computer, or **II** on a phone. Everybody's game stops and shows "Paused by Sunny";
  **anyone** can press **Resume for everyone**.
- When the round ends, everyone sees the results. **Play again** (anyone) takes everyone back to the lobby with the
  same people, ready for the next round.
- If an iPhone switches to another app, locks, or drops off the Wi-Fi, its player stands still behind a shield
  and keeps its place for **a minute**. While the game is on the phone's screen it tries to reconnect by itself
  every few seconds; a phone that was locked or in another app reconnects as soon as the game is back on screen.
  Either way it carries on in the same place.
- After that minute (or straight away if someone presses **Leave**) a paint-bot plays their place, and a phone
  that is still trying shows "Game over for now". Opening the address again on **the same phone or iPad** and
  tapping **Join** gives the place back, where the bot left it (each device is recognised by itself, not by its
  name, so a different device with the same name joins as someone new).
- **Keep the game window visible on the PC.** A browser stops running a game it can't show: if the window is
  minimised, covered by another window (the Command Prompt too), or the PC locks or goes to sleep, the round
  pauses and the phones show "Waiting for the host's screen" until it is back. Put the Command Prompt to one side
  or behind the browser, not on top of it.
- **So Windows doesn't stop a round:** Start → Settings → System → **Power & battery** (Windows 11; **Power &
  sleep** on Windows 10) → **Screen and sleep**: set "When plugged in, turn off my screen after" and "put my device
  to sleep after" to 30 minutes or **Never** while you play (and put them back afterwards if you like). If a
  screen saver locks the PC, turn it off under Settings → Personalisation → Lock screen → Screen saver (untick "On
  resume, display logon screen").
- To finish, click **Stop hosting** (or close the browser) and press **Ctrl + C** in the Command Prompt. The phones
  then show "The host left" with a button back to the start screen.

Good to know: `npm run host` only serves the game's own files, and only while the Command Prompt is open. It is
meant for your home network: there are no passwords, so don't run it on public Wi-Fi. The plain address
(`http://192.168.1.23:4173/`) still works on phones too, just without tilting. If port 4443 is taken, use
`npm run host -- --https-port 4444`; `npm run host -- --no-https` leaves the secure address out.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `'node' is not recognized` or `'npm' is not recognized` | Node.js isn't installed or the window was opened before installing. Close it and open a new one. |
| `Unsupported engine` / `EBADENGINE` | Your Node.js is too old or too new. Run `node --version`; you need 22.21+ or 24.5+. Install from section 1. |
| `npm ERR! enoent ... package.json` | The Command Prompt isn't inside the game folder. Redo step 3. |
| `Port 5173 is already in use` | The game is already running in another Command Prompt. Use that one, or close it first. |
| The page is blank or black | Make sure you're on Chrome or Edge, and try refreshing the page. |
| The game is slow or choppy | Add `?quality=low` to the end of the address (`http://localhost:5173/?quality=low`): fewer effects, smaller shadows, fewer plants and a lower resolution, with the same colours. The older `?lowfx` still works as before (no effects at all, full resolution). |
| A phone can't open the `npm run host` address (it spins, then "Safari can't open the page") | 1. Windows Firewall: search the Start menu for **Allow an app through Windows Firewall**, click **Change settings**, find **Node.js JavaScript Runtime** and tick **Private** (not Public); if Node.js is not in the list, click **Allow another app...** and choose `C:\Program Files\nodejs\node.exe`. 2. The PC's network must be set to **Private**: Settings → Network & internet → Wi-Fi (or Ethernet) → your network → **Private network**. 3. Same Wi-Fi: a **guest** network (or some mesh systems with "client isolation" / "AP isolation") keeps devices apart; join the main network, or turn isolation off in the router app. 4. A **VPN** on the PC or the phone can hide the home network: turn it off while playing. 5. The address printed first is usually right; if not, try the others the Command Prompt lists. |
| A phone shows "This Connection Is Not Private" / "Your connection is not private" | Expected the first time on the secure address: see section 7, step 5 (Show Details → visit this website → Visit Website on iPhone; Advanced → Proceed on Android). |
| "Tilt needs the secure address" | The phone opened the plain `http://...:4173` address. Open the `https://...:4443` address the Command Prompt shows (or scan its QR code). |
| Tilt doesn't move me | Tap **II** and check Controls says **Tilt**. On iPhone, tilting needs **Allow** for Motion & Orientation (section 7, step 5). Hold still and tap **Centre** if you drift. |
| Tilting forward moves you sideways | Hold the phone tipped towards you (not flat) and tap **Centre**: the game then works out which way your phone reports tilt (some phones, like the Surface Duo, report it a quarter turn off). If it is still wrong, tap **II** and set **Tilt fix** to where forward went (**Went right**, **Went left** or **Went back**); the phone remembers it. If that doesn't help either, add `?tiltdebug` to the end of the address (for example `https://192.168.1.23:4443/?tiltdebug`) and send a screenshot of the line at the top of the screen. |
| A phone can open the `http://...:4173` address but not the `https://...:4443` one | Windows Firewall lets Node.js through as a program, which normally covers both ports. If your firewall rules were set up by port instead (for example a rule that allows only TCP 4173), port 4443 is still blocked. Allow it too: Start menu → type `cmd` → right-click **Command Prompt** → **Run as administrator** → paste `netsh advfirewall firewall add rule name="Splat Squad secure" dir=in action=allow protocol=TCP localport=4443 profile=private` → Enter (it says **Ok.**). The secure game socket uses the same port 4443, so no other port is needed. Or use the plain address (no tilt). |
| `Port 4173 is already in use` | `npm run host` (or `npm run preview`) is already running in another Command Prompt: use that one or close it. Or pick another port: `npm run host -- --port 4174`. |
| "Someone is already hosting a game here" | Another browser tab on the PC already pressed **Host a game**. Use that tab, or close it and try again. |
| "Nobody is hosting a game yet" on a phone | On the PC, click **Host a game** first, then tap **Join** again. |
| "This page is older than the game on the computer" | Reload the page on the phone (pull down in Safari), then join again. |
| The phone or iPad can't open the Network address | Both must be on the same Wi-Fi, the game must be started with `npm run dev:lan`, and Windows must allow Node.js on private networks (section 6, step 3). Some guest or mesh Wi-Fi networks keep devices apart; try the main network. |
