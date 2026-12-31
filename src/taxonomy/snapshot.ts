/**
 * Bundled taxonomy snapshot: every filter dimension of gameuidatabase.com with its site IDs.
 *
 * Seeded from docs/research/taxonomy.json (homepage filter menus, 2026-11-20), completed with
 * the controls/display values and sort labels read from a recorded listing page
 * (test/fixtures/site/root--set=1_scrn=71_tag=9,15.html) and `scrn=901` "Main Menus" from that
 * page's mobile screen-type bar. Research notes, guessed labels and the broken
 * "All Transitions" (`tag=X`) link are left out.
 *
 * Regenerate with `npm run taxonomy:regenerate` (scripts/regenerate-taxonomy.ts): it overlays
 * the live homepage menus on this file and rewrites everything below this comment, keeping
 * the values and aliases the homepage doesn't show. The server does the same overlay at run
 * time every 7 days (src/taxonomy/provider.ts).
 *
 * Data only. Containers (no `id`) are the site's menu groups, sections and dropdowns; leaves
 * carry the site ID. An ID may appear under several containers (the site lists it in several
 * menus).
 */
import type { TaxonomySnapshot } from "./types.js";

export const BUNDLED_SNAPSHOT: TaxonomySnapshot = {
  capturedAt: "2026-11-20",
  source: "https://www.gameuidatabase.com/ (filter menus)",
  dimensions: [
    {
      key: "screen_type",
      label: "Screen type",
      param: "scrn",
      scope: "screen",
      description: "UI category of a screen (Title Screen, Inventory, Minimap...). Hierarchical: group > section > dropdown > item; 'All ...' items and IDs 901-907 cover a whole group. A listing takes one screen type.",
      values: [
        {
          name: "Screen Categories",
          children: [
            {id: 901, name: "Main Menus"},
            {id: 903, name: "Tutorials"},
            {id: 904, name: "All Gameplay & HUDs", aliases: ["HUDs"]},
            {id: 905, name: "Maps"},
            {id: 906, name: "Items & Unlocks"},
            {id: 907, name: "Buttons & Controls"},
          ],
        },
        {
          name: "Title & System Menus",
          children: [
            {
              name: "Title",
              children: [
                {id: 1, name: "Title Screen", aliases: ["Title Screens"]},
                {id: 2, name: "Mode & Screen Select", shorthands: ["Mode Selection"]},
                {id: 4, name: "Game Difficulty", aliases: ["Difficulty"]},
                {id: 22, name: "Load/Save"},
                {id: 3, name: "Loading Screen"},
                {id: 7, name: "Credits"},
              ],
            },
            {
              name: "Settings",
              children: [
                {id: 26, name: "Settings Menu", aliases: ["Settings: Menu"]},
                {
                  name: "Settings Options",
                  children: [
                    {id: 21, name: "All Settings Options", aliases: ["Settings Options", "Settings"]},
                    {id: 35, name: "Gameplay", aliases: ["Settings: Gameplay"]},
                    {id: 28, name: "Display", aliases: ["Settings: Display"]},
                    {id: 29, name: "Audio", aliases: ["Settings: Audio"]},
                    {id: 30, name: "UI & Accessibility", aliases: ["Settings: UI & Accessibility"]},
                    {id: 27, name: "Language"},
                  ],
                },
                {id: 23, name: "Button Layouts"},
              ],
            },
            {
              name: "Modals and Overlays",
              children: [
                {id: 34, name: "Cutscenes & Story"},
                {id: 162, name: "Dialogue & Speech"},
                {id: 152, name: "Guided Tutorial"},
                {
                  name: "Modals & Popups",
                  children: [
                    {id: 902, name: "All Modals & Popups", aliases: ["Modals & Popups"]},
                    {id: 5, name: "Dialogue Choice"},
                    {id: 33, name: "Item Get", aliases: ["Modal: Item Get"]},
                    {id: 31, name: "Info & Tutorial", aliases: ["Modal: Info & Tutorial"]},
                    {id: 32, name: "Option & Menu"},
                  ],
                },
                {id: 105, name: "Character Intro"},
                {id: 101, name: "Progress/Feature Unlocked"},
              ],
            },
          ],
        },
        {
          name: "Game States",
          children: [
            {
              name: "Pre-Game",
              children: [
                {id: 41, name: "Character Select"},
                {
                  name: "Stage/Level Select",
                  children: [
                    {id: 42, name: "All Stage/Level Select", aliases: ["Stage/Level Select"]},
                    {id: 6, name: "World Map"},
                  ],
                },
                {
                  name: "Game Setup",
                  children: [
                    {id: 45, name: "All Custom Game Rules", aliases: ["Game Setup"]},
                    {id: 8, name: "Choose Players"},
                    {id: 40, name: "Level/Round Difficulty"},
                  ],
                },
                {
                  name: "Pre-Game Menu",
                  children: [
                    {id: 43, name: "All Pre-Game Menu", aliases: ["Pre-Game Menu", "Pre-Game & Lobby"]},
                    {id: 56, name: "Loadout"},
                  ],
                },
              ],
            },
            {
              name: "Mid-Game",
              children: [
                {id: 103, name: "Stage Intro"},
                {id: 44, name: "Pause"},
                {id: 49, name: "Change Class/Party"},
                {id: 50, name: "Mid-Game Mission Accept"},
                {id: 36, name: "Loot Selection"},
              ],
            },
            {
              name: "Game End",
              children: [
                {id: 51, name: "Failure & Game Over", shorthands: ["Failure"]},
                {id: 52, name: "Level Complete", shorthands: ["Success"]},
                {id: 53, name: "Results Screen"},
                {id: 54, name: "Rewards and Experience"},
                {id: 55, name: "Leaderboards & Ranking"},
                {id: 48, name: "Post-Game Menu"},
              ],
            },
          ],
        },
        {
          name: "Stats and Resources",
          children: [
            {
              name: "Stats",
              children: [
                {
                  name: "Player Menus",
                  children: [
                    {id: 61, name: "All Player Menus", aliases: ["Player Menus"]},
                    {id: 66, name: "Action Menu"},
                  ],
                },
                {
                  name: "Unlocked Units",
                  children: [
                    {id: 60, name: "View Collection"},
                    {id: 59, name: "Unit Sub-Screens"},
                  ],
                },
                {id: 62, name: "Team Summary"},
                {id: 67, name: "Overview & Stats"},
                {id: 63, name: "Ability List"},
                {id: 65, name: "Maintenance & Management"},
              ],
            },
            {
              name: "Resource Management",
              children: [
                {
                  name: "Inventory",
                  children: [
                    {id: 100, name: "All Inventory", aliases: ["Inventory"]},
                    {id: 71, name: "Browse", aliases: ["Inventory: Browse"], shorthands: ["Inventory"]},
                    {id: 70, name: "Transfer", aliases: ["Inventory (Transfer)"]},
                    {id: 77, name: "Inspect Item", aliases: ["Inventory: Inspect Item"]},
                  ],
                },
                {
                  name: "Equipping",
                  children: [
                    {id: 76, name: "All Equipping", aliases: ["Equipping"]},
                    {id: 79, name: "Loadout Overview", aliases: ["Equipping: Overview & Loadout"]},
                    {id: 84, name: "Selection", aliases: ["Equipping: Selection"]},
                  ],
                },
                {
                  name: "Buying & Trading",
                  children: [
                    {id: 72, name: "All Buying & Trading", aliases: ["Buying & Trading"]},
                    {id: 85, name: "Browse", aliases: ["Buying & Trading: Browsing"]},
                    {id: 80, name: "Confirm Purchase"},
                  ],
                },
                {id: 20, name: "Change Skin or Accessory"},
                {
                  name: "Character Customization",
                  children: [
                    {id: 38, name: "All Character Editing", aliases: ["Character Customization"]},
                    {id: 58, name: "Name Entry"},
                    {id: 19, name: "Select Preset"},
                    {id: 37, name: "Gender & Body Selection"},
                    {id: 39, name: "Set Class, Stats & Information"},
                    {id: 57, name: "Confirm Character"},
                  ],
                },
                {id: 69, name: "Sub-Equip & Tweak"},
                {id: 18, name: "World Customization"},
              ],
            },
            {
              name: "Upgrades and Unlocks",
              children: [
                {
                  name: "Upgrading & Ranking Up",
                  children: [
                    {id: 73, name: "All Upgrading & Ranking Up", aliases: ["Upgrading & Ranking Up"]},
                    {id: 89, name: "Browse"},
                    {id: 97, name: "Inspect & Confirm"},
                    {id: 87, name: "Choose Stat", aliases: ["Upgrade: Choose Stat"]},
                  ],
                },
                {
                  name: "Unlockable Upgrades",
                  children: [
                    {id: 99, name: "All Unlockable Upgrades", aliases: ["Unlockable Upgrades"]},
                    {id: 64, name: "Skill Tree"},
                    {id: 90, name: "Purchase Upgrades"},
                  ],
                },
                {id: 75, name: "Crafting"},
                {id: 88, name: "Choose Boon/Upgrade"},
              ],
            },
          ],
        },
        {
          name: "Information",
          children: [
            {
              name: "Knowledge",
              children: [
                {id: 92, name: "Codex & Journal"},
                {
                  name: "Tutorials and Guides",
                  children: [
                    {id: 93, name: "All Tutorials and Guides", aliases: ["Tutorials and Guides"]},
                    {id: 98, name: "Directory"},
                    {id: 106, name: "Slides", aliases: ["Tutorials and Guides: Slides"]},
                  ],
                },
                {
                  name: "Logs and History",
                  children: [
                    {id: 104, name: "All Logs and History", aliases: ["Logs and History"]},
                    {id: 107, name: "Inbox & Outbox"},
                    {id: 108, name: "Calendar"},
                  ],
                },
              ],
            },
            {
              name: "Progress",
              children: [
                {id: 109, name: "Information Hub", hidden: true},
                {id: 91, name: "Area Map"},
                {id: 81, name: "Missions and Quests"},
                {id: 82, name: "Challenges & Achievements"},
                {id: 83, name: "Profile & Game Totals", aliases: ["Game Totals and Progress"]},
              ],
            },
            {
              name: "Collection",
              children: [
                {id: 119, name: "Collection & Extras Hub"},
                {id: 94, name: "Collectables Menu"},
                {id: 129, name: "Gallery Menu"},
                {
                  name: "Collectable Viewers",
                  children: [
                    {id: 95, name: "All Collectible Types", aliases: ["Collectable Viewers"]},
                    {id: 127, name: "Gallery & Concept Viewer"},
                    {id: 117, name: "3D Model Viewer"},
                    {id: 118, name: "Video Player", hidden: true},
                    {id: 120, name: "Notes, Documents, Intel", aliases: ["Documents and Intel"]},
                    {id: 128, name: "User-Generated Image"},
                  ],
                },
                {id: 25, name: "Sound & Music Player"},
              ],
            },
          ],
        },
        {
          name: "Meta-Game Features",
          children: [
            {
              name: "Service & Social",
              children: [
                {id: 102, name: "Updates, News & Notifications", aliases: ["News/Updates & Notifications"]},
                {id: 111, name: "Profile Customization"},
                {
                  name: "Friends & Players",
                  children: [
                    {id: 196, name: "Friends List & Invite"},
                    {id: 199, name: "Session/Party Player List"},
                    {id: 200, name: "Report Player"},
                    {id: 83, name: "Player Profiles"},
                  ],
                },
                {
                  name: "Chat & Communication",
                  children: [
                    {id: 113, name: "Chat Shortcuts & Emotes"},
                    {id: 195, name: "Edit Chat Shortcuts"},
                    {id: 197, name: "Chat Screen"},
                    {id: 198, name: "Construct Message"},
                  ],
                },
                {
                  name: "Online Play",
                  children: [
                    {id: 184, name: "Hub Menu"},
                    {id: 182, name: "Create Custom Game"},
                    {id: 181, name: "Matchmaking Lobby"},
                    {id: 183, name: "Map Voting"},
                    {id: 180, name: "Server/Player Browser"},
                    {id: 186, name: "Matchmaking Search"},
                  ],
                },
                {id: 55, name: "Leaderboards & Ranking"},
              ],
            },
            {
              name: "Content Creation",
              children: [
                {id: 24, name: "Photo & Camera Mode"},
                {
                  name: "Level Editor",
                  children: [
                    {id: 148, name: "Home/Directory"},
                    {id: 188, name: "Create New Level"},
                    {id: 189, name: "Select Part"},
                    {id: 187, name: "Level Options"},
                  ],
                },
                {
                  name: "Decals & Liveries",
                  children: [
                    {id: 190, name: "Home/Directory"},
                    {id: 193, name: "Decal & Livery Editor"},
                    {id: 191, name: "Choose Material"},
                    {id: 192, name: "Decal Placement"},
                    {id: 194, name: "Browse Character Edits"},
                  ],
                },
                {
                  name: "Content Discovery",
                  children: [
                    {id: 114, name: "Browse Player Content"},
                    {id: 130, name: "Level Browser"},
                    {id: 144, name: "Level Profile"},
                  ],
                },
              ],
            },
            {
              name: "Monetisation",
              children: [
                {id: 121, name: "Premium Store (IAP/DLC)"},
                {id: 126, name: "Offers & Bundles"},
                {id: 122, name: "Currency Store"},
                {id: 124, name: "Daily and Timed Rewards"},
                {
                  name: "Season Pass & Events",
                  children: [
                    {id: 175, name: "All Season Pass & Events", aliases: ["Season Pass & Events"]},
                    {id: 176, name: "Registration & Info"},
                    {id: 123, name: "Rewards Ladder"},
                  ],
                },
                {
                  name: "Gachas, Crates & Boosters",
                  children: [
                    {id: 125, name: "All Gachas, Crates & Boosters", aliases: ["Gachas, Crates & Boosters"]},
                    {id: 177, name: "Purchase & Selection"},
                    {id: 178, name: "Reveal"},
                    {id: 179, name: "Prizes & Rewards"},
                  ],
                },
                {id: 96, name: "Upcoming Unlocks"},
              ],
            },
          ],
        },
        {
          name: "HUD: Info & Notifications",
          children: [
            {
              name: "Stats & Resources",
              children: [
                {id: 133, name: "Player Vitals", shorthands: ["Health and Vitals"]},
                {id: 131, name: "Equipped Items & Abilities"},
                {id: 139, name: "Collection Counters"},
                {id: 140, name: "Rank & Position"},
                {id: 143, name: "Enemy Health & Damage"},
              ],
            },
            {
              name: "HUD Messages",
              children: [
                {
                  name: "Info and Notifications",
                  children: [
                    {id: 145, name: "All Info and Notifications", aliases: ["Info and Notifications"]},
                    {id: 159, name: "Tutorials & Hints", aliases: ["Notification: Tutorials & Hints"]},
                    {id: 157, name: "Game State"},
                    {id: 156, name: "Objective"},
                    {id: 158, name: "Unlocks & Achievements", aliases: ["Notification: Unlocks & Achievements"]},
                    {id: 172, name: "Skill Use"},
                    {id: 160, name: "Game/Combat Log"},
                  ],
                },
                {id: 161, name: "Area/Level Name"},
                {id: 141, name: "Loot & Exp Log"},
                {id: 136, name: "Scoring & Combos"},
              ],
            },
            {
              name: "Goal & Navigation",
              children: [
                {id: 137, name: "Clock & Timer"},
                {
                  name: "Objectives & Goals",
                  children: [
                    {id: 153, name: "All Objectives & Goals", aliases: ["Objectives & Goals"]},
                    {id: 155, name: "Pinned Mission", aliases: ["Objectives: Pinned Mission"]},
                    {id: 156, name: "Notification"},
                  ],
                },
                {id: 163, name: "Waypoints and Markers", shorthands: ["Waypoints"]},
                {id: 135, name: "Minimap"},
                {id: 165, name: "Compass"},
              ],
            },
          ],
        },
        {
          name: "Gameplay & Controls",
          children: [
            {
              name: "Overlay Menus",
              children: [
                {
                  name: "Item & Ability Menus",
                  children: [
                    {id: 132, name: "All Item & Ability Menus", aliases: ["Item & Ability Menus"]},
                    {id: 168, name: "Weapon Wheel"},
                    {id: 169, name: "Selection Menu"},
                    {id: 174, name: "Cross Menu", aliases: ["Item/Ability: Cross Menu"]},
                  ],
                },
                {
                  name: "Selection & Targeting",
                  children: [
                    {id: 47, name: "All Selection & Targeting", aliases: ["Selection & Targeting"]},
                    {id: 171, name: "Lock On Target"},
                  ],
                },
                {id: 46, name: "Object & Player Placement"},
                {id: 113, name: "Chat Shortcuts & Emotes"},
              ],
            },
            {
              name: "Controls",
              children: [
                {id: 151, name: "Button Prompts (Contextual)"},
                {id: 154, name: "Weapon Pickup Prompt"},
                {id: 150, name: "Quick Time Event"},
                {id: 146, name: "Controls Reference"},
                {id: 185, name: "Item & Ability Buttons"},
                {id: 147, name: "Mobile Controls"},
              ],
            },
            {
              name: "Misc",
              children: [
                {id: 167, name: "Spectral Vision"},
                {
                  name: "Weapon Reticles",
                  children: [
                    {id: 170, name: "All Weapon Reticles", aliases: ["Weapon Reticles"]},
                    {id: 173, name: "Throwing Arc"},
                  ],
                },
                {id: 164, name: "Object/NPC Information"},
                {id: 134, name: "Minigames"},
                {id: 138, name: "Hacking and Lockpicking"},
              ],
            },
          ],
        },
        {
          name: "Not in site menus",
          children: [
            {id: 68, name: "Inventory: Home & Directory"},
            {id: 166, name: "Enemy Indicators"},
          ],
        },
      ],
    },
    {
      key: "platform",
      label: "Platform",
      param: "plat",
      scope: "game",
      description: "Target platform of the game. A listing takes one platform.",
      values: [
        {id: 1, name: "PC & Console"},
        {id: 2, name: "Mobile & Tablet"},
        {id: 3, name: "Retro Handheld"},
        {id: 4, name: "Virtual Reality", aliases: ["VR"]},
        {id: 5, name: "Playdate"},
      ],
    },
    {
      key: "genre",
      label: "Genre",
      param: "tag",
      scope: "game",
      description: "Game genre.",
      values: [
        {id: 15, name: "Action"},
        {id: 14, name: "Card"},
        {id: 8, name: "Casual/Puzzle"},
        {id: 2, name: "Fighting"},
        {id: 3, name: "Flying"},
        {id: 17, name: "Free to Play"},
        {id: 31, name: "Management"},
        {id: 26, name: "Match 3 & Block"},
        {id: 6, name: "Music & Rhythm"},
        {id: 30, name: "Open World"},
        {id: 7, name: "Platformer"},
        {id: 27, name: "Point and Click"},
        {id: 4, name: "Racing"},
        {id: 13, name: "Roguelike"},
        {id: 9, name: "RPG"},
        {id: 1, name: "Shooter"},
        {id: 10, name: "Sport"},
        {id: 11, name: "Stealth"},
        {id: 12, name: "Strategy"},
        {id: 16, name: "Story/Novel"},
        {id: 18, name: "Survival"},
        {id: 19, name: "User Creation"},
      ],
    },
    {
      key: "game_aesthetic",
      label: "Game aesthetic",
      param: "tag",
      scope: "game",
      description: "Overall art direction of the game.",
      values: [
        {id: 20, name: "2D Art"},
        {id: 22, name: "3D Realistic"},
        {id: 21, name: "3D Stylized"},
        {id: 24, name: "Low Poly"},
        {id: 25, name: "Retro"},
      ],
    },
    {
      key: "camera",
      label: "Camera",
      param: "tag",
      scope: "game",
      description: "Camera perspective of the game.",
      values: [
        {id: 40, name: "First Person"},
        {id: 42, name: "Isometric/Grid"},
        {id: 44, name: "Side View"},
        {id: 41, name: "Third Person"},
        {id: 43, name: "Top Down"},
      ],
    },
    {
      key: "theme",
      label: "Theme",
      param: "tag",
      scope: "game",
      description: "Setting or theme of the game.",
      values: [
        {id: 71, name: "Abstract"},
        {id: 54, name: "Ancient Greece"},
        {id: 60, name: "Asian"},
        {id: 61, name: "Cartoon"},
        {id: 50, name: "Criminal"},
        {id: 56, name: "Detective"},
        {id: 62, name: "Fantasy"},
        {id: 63, name: "Futuristic"},
        {id: 64, name: "Horror"},
        {id: 74, name: "Jungle & Ruins"},
        {id: 65, name: "Medieval"},
        {id: 98, name: "Paranormal"},
        {id: 66, name: "Pirate"},
        {id: 67, name: "Post-Apocalypse"},
        {id: 68, name: "Real World"},
        {id: 97, name: "Snowscape"},
        {id: 57, name: "Spy"},
        {id: 69, name: "Steampunk"},
        {id: 78, name: "Superhero"},
        {id: 72, name: "Underworld"},
        {id: 75, name: "Urban & City"},
        {id: 104, name: "Viking"},
        {id: 73, name: "War & Army"},
        {id: 70, name: "Western"},
        {id: 59, name: "Wholesome"},
      ],
    },
    {
      key: "age_rating",
      label: "Age rating",
      param: "tag",
      scope: "game",
      description: "ESRB / PEGI rating.",
      values: [
        {id: 28, name: "ESRB Everyone", aliases: ["ESRB E"]},
        {id: 33, name: "ESRB Everyone 10+", aliases: ["ESRB E10+"]},
        {id: 32, name: "ESRB Teen", aliases: ["ESRB T"]},
        {id: 35, name: "ESRB Mature", aliases: ["ESRB M"]},
        {id: 36, name: "PEGI 3"},
        {id: 37, name: "PEGI 7"},
        {id: 38, name: "PEGI 12"},
        {id: 39, name: "PEGI 16"},
        {id: 45, name: "PEGI 18"},
      ],
    },
    {
      key: "controls_display",
      label: "Controls & display",
      param: "tag",
      scope: "game",
      description: "Input devices and display formats. The site pairs these with a platform: PC & Console for Gamepad...Free Pointer, Widescreen and CRT & Letterbox; Mobile & Tablet for Phone, Tablet, Touch Screen, Landscape and Portrait; Virtual Reality for VR Pointer and Motion Control; Retro Handheld for Dual Screen.",
      values: [
        {
          name: "Controls",
          children: [
            {id: 80, name: "Gamepad", aliases: ["Controller"]},
            {id: 85, name: "Xbox"},
            {id: 84, name: "Playstation"},
            {id: 86, name: "Switch / Wii U", aliases: ["Switch / WiiU", "Nintendo"]},
            {id: 81, name: "Mouse"},
            {id: 87, name: "Keyboard"},
            {id: 83, name: "Free Pointer"},
            {id: 89, name: "Phone"},
            {id: 88, name: "Tablet"},
            {id: 82, name: "Touch Screen", aliases: ["Touch"]},
            {id: 90, name: "VR Pointer"},
            {id: 91, name: "Motion Control"},
          ],
        },
        {
          name: "Display",
          children: [
            {id: 92, name: "Widescreen"},
            {id: 96, name: "CRT & Letterbox"},
            {id: 95, name: "Dual Screen"},
            {id: 93, name: "Landscape"},
            {id: 94, name: "Portrait"},
          ],
        },
      ],
    },
    {
      key: "ui_style",
      label: "UI style",
      param: "tag",
      scope: "screen",
      description: "Visual style of the UI.",
      values: [
        {id: 109, name: "Flat Styles (Combined)"},
        {id: 102, name: "Skeuomorphic Styles", aliases: ["Skeuomorphic"]},
        {id: 105, name: "Art & Vector"},
        {id: 100, name: "Flat"},
        {id: 101, name: "Flat 2.0"},
        {id: 108, name: "Flat-Minimalist"},
        {id: 107, name: "Flat-Textured"},
        {id: 106, name: "Hand-Painted"},
        {id: 103, name: "Pixel"},
      ],
    },
    {
      key: "ui_elements",
      label: "UI elements",
      param: "tag",
      scope: "screen",
      description: "Layout and structural elements of the screen.",
      values: [
        {id: 120, name: "3D Space"},
        {id: 122, name: "Diegetic"},
        {id: 132, name: "Icons"},
        {id: 129, name: "Image Grid"},
        {id: 133, name: "List Menu"},
        {id: 130, name: "Radial Menu"},
        {id: 128, name: "Scroll Right"},
        {id: 127, name: "Side Menu"},
        {id: 131, name: "Tabs"},
        {id: 125, name: "Tile Menu"},
        {id: 136, name: "Tooltip"},
      ],
    },
    {
      key: "shape_pattern",
      label: "Patterns & shapes",
      param: "tag",
      scope: "screen",
      description: "Decorative patterns and shapes.",
      values: [
        {id: 141, name: "Art Deco"},
        {id: 152, name: "Barcode & Tag"},
        {id: 154, name: "Blueprint/Chart"},
        {id: 155, name: "Border Pattern"},
        {id: 151, name: "Circles"},
        {id: 146, name: "Gothic"},
        {id: 145, name: "Halftone"},
        {id: 164, name: "Memphis"},
        {id: 168, name: "Nature"},
        {id: 148, name: "Nordic/Celtic"},
        {id: 143, name: "Ornate"},
        {id: 157, name: "Runes"},
        {id: 123, name: "Skew & Wonk"},
        {id: 150, name: "Stripes"},
        {id: 156, name: "Tiled Backdrop"},
        {id: 121, name: "Tilted"},
        {id: 144, name: "Tribal"},
        {id: 142, name: "Wavy Freehand"},
      ],
    },
    {
      key: "material_texture",
      label: "Materials & textures",
      param: "tag",
      scope: "screen",
      description: "Materials and textures used in the UI.",
      values: [
        {id: 175, name: "Book & Folio"},
        {id: 169, name: "Brush Stroke"},
        {id: 170, name: "Distress"},
        {id: 171, name: "Glowing Edges"},
        {id: 166, name: "Grain/Noise"},
        {id: 163, name: "Grunge Brush"},
        {id: 176, name: "Linen & Textile"},
        {id: 162, name: "Metal Border"},
        {id: 160, name: "Paper"},
        {id: 149, name: "Pen & Pencil"},
        {id: 165, name: "Scanline/Grid"},
        {id: 172, name: "Splat"},
        {id: 167, name: "Stone"},
        {id: 161, name: "Wood"},
      ],
    },
    {
      key: "video_transition",
      label: "Video transitions",
      param: "tag",
      scope: "video",
      description: "Transition type shown in a UI video.",
      values: [
        {id: 220, name: "Menu Navigation"},
        {id: 224, name: "Camera Pan"},
        {id: 226, name: "Cascade"},
        {id: 230, name: "Fade"},
        {id: 235, name: "Morph"},
        {id: 240, name: "Phase In & Out"},
        {id: 225, name: "Pop Up & Out"},
        {id: 221, name: "Screen Wipes"},
        {id: 223, name: "Sequence/Intro"},
        {id: 233, name: "Sideways Slide"},
        {id: 239, name: "Vertical Slide"},
      ],
    },
    {
      key: "video_animation",
      label: "Video looping animations",
      param: "tag",
      scope: "video",
      description: "Looping animation shown in a UI video.",
      values: [
        {id: 231, name: "Backdrop"},
        {id: 222, name: "Panel Outline"},
        {id: 238, name: "Nav Cursor"},
        {id: 234, name: "VFX/Particles"},
        {id: 229, name: "Flicker & Distort"},
        {id: 236, name: "Parallax"},
      ],
    },
    {
      key: "colour_hue",
      label: "Colour hue",
      param: "hex",
      scope: "screen",
      description: "Hue family (first field of the hex filter). 0 = neutral (white/grey/black); 31/32 = all warm/cool hues.",
      values: [
        {id: 31, name: "All Warm Hues"},
        {id: 32, name: "All Cool Hues"},
        {id: 1, name: "Red"},
        {id: 2, name: "Amber"},
        {id: 3, name: "Bronze"},
        {id: 4, name: "Orange"},
        {id: 5, name: "Yellow"},
        {id: 6, name: "Lime"},
        {id: 7, name: "Green"},
        {id: 8, name: "Teal"},
        {id: 9, name: "Aqua"},
        {id: 10, name: "Blue"},
        {id: 11, name: "Purple"},
        {id: 12, name: "Magenta"},
        {id: 13, name: "Pink"},
        {id: 0, name: "Neutral", aliases: ["Neutral (White/Grey/Charcoal/Black)"]},
      ],
    },
    {
      key: "colour_shade",
      label: "Colour shade",
      param: "hex",
      scope: "screen",
      description: "Shade group (second field of the hex filter).",
      values: [
        {id: 0, name: "Neutral"},
        {id: 1, name: "Neon"},
        {id: 2, name: "Pure"},
        {id: 3, name: "Deep"},
        {id: 4, name: "Bright Pastel"},
        {id: 5, name: "Light Pastel"},
        {id: 6, name: "Pale"},
        {id: 7, name: "Deep Pastel"},
        {id: 8, name: "Dark Pastel"},
        {id: 9, name: "Grey"},
        {id: 10, name: "Dark"},
        {id: 11, name: "Dull"},
        {id: 12, name: "Charcoal"},
        {id: 13, name: "Light Grey"},
        {id: 14, name: "Dark Grey"},
        {id: 15, name: "Near-Black"},
        {id: 16, name: "Dark Charcoal"},
        {id: 17, name: "Dullest"},
        {id: 18, name: "Darkest"},
      ],
    },
    {
      key: "sort",
      label: "Sort order",
      param: "sort",
      scope: "listing",
      description: "Order of a listing.",
      values: [
        {id: 0, name: "A-Z", aliases: ["Alphabetical", "Name"]},
        {id: 1, name: "Recently Added", aliases: ["Recent", "Latest"]},
        {id: 2, name: "Release Date (Newest)", aliases: ["Newest Release", "Newest"]},
        {id: 3, name: "Z-A", aliases: ["Reverse Alphabetical"]},
        {id: 4, name: "Release Date (Oldest)", aliases: ["Oldest Release", "Oldest"]},
        {id: 5, name: "Meta Score", aliases: ["Metascore", "Metacritic"]},
      ],
    },
  ],
};
