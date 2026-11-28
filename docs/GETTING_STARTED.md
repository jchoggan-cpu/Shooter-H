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
score after 5 minutes) or **Practice** (balloons and practice buddies on Mountain Pass and Training Ground). Pick a
character: click the names to see each one turn round in the preview, with bars for size, speed, jump, how sturdy
they are, how much paint they carry and how fast they fire, and their special skill. Then pick a
map, and for Team Splat the team size, how tricky the paint-bots are, and how many splats paint you out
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
- **Esc**: get your mouse back (in Team Splat this pauses the round: click **Resume** to carry on)

Gear: everyone starts with the **Paint Popper**, which never runs out; every 8th ball is a sparkly **Lucky Glob** that
splashes a little (watch the star charm grow when the next one is lucky). Glowing pads around the arena hold toy gear:
walk over one to pick it up. When someone is painted out, the gear they found falls to the floor for anyone to
grab.

- **1** / **2** or the **mouse wheel**: switch between the Paint Popper and the blaster you picked up
- **Q**: back to the blaster you used last
- **G** or **right click**: throw a water balloon, drop a sneaky splat mine or open a pop-up paint shield
- **F**: swap what you carry for the item you are standing on

The gear card at the bottom of the screen shows what you have and how much paint or how many uses are left.

**Leave the Command Prompt open while you play**: closing it stops the game. To stop it on purpose, click the
Command Prompt and press **Ctrl + C**.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `'node' is not recognized` or `'npm' is not recognized` | Node.js isn't installed or the window was opened before installing. Close it and open a new one. |
| `Unsupported engine` / `EBADENGINE` | Your Node.js is too old or too new. Run `node --version`; you need 22.21+ or 24.5+. Install from section 1. |
| `npm ERR! enoent ... package.json` | The Command Prompt isn't inside the game folder. Redo step 3. |
| `Port 5173 is already in use` | The game is already running in another Command Prompt. Use that one, or close it first. |
| The page is blank or black | Make sure you're on Chrome or Edge, and try refreshing the page. |
| The game is slow or choppy | Add `?lowfx` to the end of the address (`http://localhost:5173/?lowfx`) to turn off the heavier effects. |
