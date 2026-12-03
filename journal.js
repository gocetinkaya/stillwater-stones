'use strict';
// The stone journal, the achievements and the lifetime counts behind them. The game
// (pond.js) reports what happens through the note* functions below; this file keeps the
// record in localStorage under JOURNAL_KEY (the run being played is pond.js's own) and
// draws the journal, the toasts and the journal button's dot.
// Facts on the stones follow their English Wikipedia articles, checked December 2026.
const JOURNAL_KEY='stillwater.journal.v1';
const STONE_INFO=[
  {kind:'A small, water-worn stone',
   made:'Any rock at all: quartz, flint, granite, basalt and many more',
   hardness:'Varies with the rock',
   colour:'Whatever rock it broke from, often crossed by veins of quartz',
   found:'Beaches, riverbeds and lake shores all over the world',
   notes:['Geologists call a stone a pebble when it is between 4 and 64 millimetres across. Waves and currents roll it against its neighbours until every edge is worn away.',
          'Pebble tools shaped by early humans are among the oldest man-made objects ever found, and the Curiosity rover came across rounded pebbles on Mars, a sign that water once ran there.'],
   wiki:'https://en.wikipedia.org/wiki/Pebble'},
  {kind:'A red-orange variety of chalcedony',
   made:'Chalcedony, a very fine-grained quartz (silicon dioxide)',
   hardness:'6.5 to 7',
   colour:'Iron oxide in the stone, from pale orange to almost black',
   found:'India, Brazil, Sri Lanka, Indonesia, Peru, Iran, Siberia and Germany',
   notes:['Its name goes back to the Latin for the cornel cherry, a fruit of the same glowing red.',
          'Faceted carnelian beads were laid in graves at Varna, in what is now Bulgaria, more than six thousand years ago.'],
   wiki:'https://en.wikipedia.org/wiki/Carnelian'},
  {kind:'Two different stones under one name',
   made:'Nephrite (an amphibole) or jadeite (a pyroxene), each a dense mat of interlocking crystals',
   hardness:'6 to 7',
   colour:'Iron makes nephrite greener; jadeite runs from white and green to lavender, orange and black',
   found:'Myanmar, the rivers of Xinjiang near Khotan, British Columbia, Russia, Guatemala and New Zealand',
   notes:['The English word comes from the Spanish piedra de ijada, "flank stone", once thought to cure pains in the side.',
          'Myanmar supplies most of the world\'s finest jadeite. In New Zealand the Maori carve the nephrite they call pounamu, and in Japan jade is the national gemstone.'],
   wiki:'https://en.wikipedia.org/wiki/Jade'},
  {kind:'Violet quartz',
   made:'Quartz (silicon dioxide)',
   hardness:'7',
   colour:'Traces of iron, changed by natural radiation in the rock around it',
   found:'Brazil, Uruguay, Zambia, Siberia, Sri Lanka, South Korea, Arizona and Ontario',
   notes:['Its Greek name means "not intoxicated": the stone was thought to keep its wearer sober.',
          'Heated, amethyst turns yellow, orange or brown and can pass for citrine.'],
   wiki:'https://en.wikipedia.org/wiki/Amethyst'},
  {kind:'Fossilised tree resin',
   made:'Not a mineral at all: resin from ancient trees, hardened over millions of years',
   hardness:'2 to 2.5',
   colour:'Orange, brown or red by nature; tiny bubbles cloud it and other inclusions shift its tint',
   found:'The Baltic coast (above all Kaliningrad), the Dominican Republic, Myanmar and Ukraine',
   notes:['Rubbed, amber gathers static charge. Its Greek name, elektron, gave us the words electric and electricity.',
          'For thousands of years the Amber Road carried it from the Baltic down to the Mediterranean.'],
   wiki:'https://en.wikipedia.org/wiki/Amber'},
  {kind:'A deep blue rock',
   made:'Mostly lazurite, with calcite, diopside and glints of yellow pyrite',
   hardness:'5 to 5.5',
   colour:'Sulphur held inside the crystals of lazurite',
   found:'Badakhshan in Afghanistan, Chile, the Lake Baikal region of Russia, and in smaller amounts elsewhere',
   notes:['The mines of Sar-i Sang in Afghanistan have been worked for more than six thousand years. Ground to powder, the stone gave European painters the pigment ultramarine.',
          'Its name goes back to the Persian lazhward, the same root as the words azure and azul. It was set into Tutankhamun\'s funeral mask.'],
   wiki:'https://en.wikipedia.org/wiki/Lapis_lazuli'},
  {kind:'Pink quartz',
   made:'Quartz (silicon dioxide)',
   hardness:'7',
   colour:'Microscopic fibres of a mineral related to dumortierite, woven through the quartz',
   found:'The quartz cores of pegmatites, coarse-grained granite rocks',
   notes:['Its pink was long put down to rutile; it is now known to come from those tiny fibres.',
          'It forms deep underground at 400 to 700 degrees Celsius, and a polished dome of it can show a soft star of light.'],
   wiki:'https://en.wikipedia.org/wiki/Rose_quartz'},
  {kind:'A family of green magnesium minerals',
   made:'Hydrous magnesium iron silicates: antigorite, lizardite, chrysotile and some twenty varieties',
   hardness:'2.5 to 4 for most',
   colour:'Green, yellow, brown or black, often in mottled patches',
   found:'Cornwall, Ireland, Greece, the Urals, Quebec, California, New Zealand, New Caledonia and many more',
   notes:['Its name comes from the Latin serpentinus, "snake-like", after its mottled, scaly look.',
          'California made serpentine its State Rock in 1965.'],
   wiki:'https://en.wikipedia.org/wiki/Serpentine_subgroup'},
  {kind:'Feldspar with a floating sheen',
   made:'Feldspar: orthoclase and albite grown together in thin alternating layers',
   hardness:'6 to 6.5',
   colour:'Its glow, called adularescence, comes from light breaking up between those thin layers',
   found:'Sri Lanka, Myanmar, India, Madagascar, Armenia, Australia, Mexico, Norway and the United States',
   notes:['The Romans believed moonstone was moonlight turned solid.',
          'Florida made it the state gemstone in 1970, after the Moon landings launched from there, though none is found in the state.'],
   wiki:'https://en.wikipedia.org/wiki/Moonstone_(gemstone)'}
];
// Achievements. Counted ones keep a lifetime figure (stats[key]) and show their progress;
// the others are met by one event (e: the event, the lifetime stats as e.s, this game's
// score as e.score). Secret ones show only "???" until they are earned. Each has a grade by
// how hard it is (bronze, silver, gold, platinum), which colours its badge, and an icon from
// Tabler Icons (MIT, see art/tabler-license.txt).
const counted=(id,group,name,desc,key,goal,grade,icon)=>({id,group,name,desc,key,goal,grade,icon,check:e=>e.s[key]>=goal});
const once=(id,group,name,desc,check,grade,icon,secret=false)=>({id,group,name,desc,check,grade,icon,secret});
const GRADE_NAMES={bronze:'Bronze',silver:'Silver',gold:'Gold',platinum:'Platinum'};
const ACHIEVEMENTS=[
  counted('skip-3','Skipping','Skimmer','Skip stones off the water 3 times.','skips',3,'bronze','arrow-bounce'),
  counted('skip-25','Skipping','Flat Stone','Skip stones off the water 25 times.','skips',25,'silver','arrow-bounce'),
  counted('skip-100','Skipping','River Dancer','Skip stones off the water 100 times.','skips',100,'gold','arrow-bounce'),
  counted('skip-500','Skipping','Water Walker','Skip stones off the water 500 times.','skips',500,'platinum','arrow-bounce'),
  once('skip-game','Skipping','Skipping Season','Skip stones off the water 10 times in one game.',e=>e.run.skips>=10,'silver','arrow-bounce'),
  counted('cliff-5','Cliffs','Off the Wall','Knock stones against the cliffs 5 times.','cliffs',5,'bronze','mountain'),
  counted('cliff-50','Cliffs','Rebound','Knock stones against the cliffs 50 times.','cliffs',50,'silver','wall'),
  counted('cliff-250','Cliffs','Rockfall','Knock stones against the cliffs 250 times.','cliffs',250,'gold','meteor'),
  counted('cliff-1000','Cliffs','Stone Wall','Knock stones against the cliffs 1,000 times.','cliffs',1000,'platinum','volcano'),
  once('chain-2','Chains','Knock On','Set off a ×2 chain with one throw.',e=>e.chain>=2,'bronze','link'),
  once('chain-3','Chains','Ripple','Set off a ×3 chain with one throw.',e=>e.chain>=3,'bronze','chevrons-right'),
  once('chain-4','Chains','Cascade','Set off a ×4 chain with one throw.',e=>e.chain>=4,'silver','flame'),
  once('chain-5','Chains','Avalanche','Set off a ×5 chain with one throw.',e=>e.chain>=5,'silver','bolt'),
  once('chain-6','Chains','Undertow','Set off a ×6 chain with one throw.',e=>e.chain>=6,'gold','wind'),
  once('chain-7','Chains','Whirlpool','Set off a ×7 chain with one throw.',e=>e.chain>=7,'gold','tornado'),
  once('chain-8','Chains','Tempest','Set off a ×8 chain with one throw.',e=>e.chain>=8,'platinum','cloud-storm'),
  once('chain-9','Chains','Starfall','Set off a ×9 chain with one throw.',e=>e.chain>=9,'platinum','sparkles'),
  once('chain-10','Chains','Endless Ripples','Set off a ×10 chain with one throw.',e=>e.chain>=10,'platinum','infinity'),
  counted('merge-50','Merging','Stone Mason','Merge 50 pairs of stones.','merges',50,'bronze','hammer'),
  counted('merge-500','Merging','Lapidary','Merge 500 pairs of stones.','merges',500,'silver','pick'),
  counted('merge-2000','Merging','Master Lapidary','Merge 2,000 pairs of stones.','merges',2000,'gold','diamonds'),
  once('merge-game','Merging','Busy Waters','Merge 50 pairs of stones in one game.',e=>e.run.merges>=50,'silver','stack-2'),
  once('make-3','Stones','Violet Hour','Make an Amethyst.',e=>e.tier===3,'bronze','diamond'),
  once('make-4','Stones','Golden Hour','Make an Amber.',e=>e.tier===4,'bronze','sun'),
  once('make-5','Stones','Deep Blue','Make a Lapis.',e=>e.tier===5,'silver','droplet'),
  once('make-6','Stones','Rose Garden','Make a Rose quartz.',e=>e.tier===6,'silver','flower'),
  once('make-7','Stones','Snakeskin','Make a Serpentine.',e=>e.tier===7,'gold','scribble'),
  once('make-8','Stones','Moonrise','Make a Moonstone.',e=>e.tier===8,'gold','moon'),
  counted('moon-10','Stones','Many Moons','Make 10 Moonstones.','moons',10,'platinum','moon-stars'),
  once('calm','Stones','Calm Waters','Make a Moonstone before the waterline ever turns red.',e=>e.tier===8&&!e.troubled,'platinum','feather'),
  once('score-1000','Scores','Pond Keeper','Score 1,000 in one game.',e=>e.score>=1000,'bronze','medal'),
  once('score-3000','Scores','Lake Keeper','Score 3,000 in one game.',e=>e.score>=3000,'silver','award'),
  once('score-6000','Scores','Keeper of the Deep','Score 6,000 in one game.',e=>e.score>=6000,'gold','trophy'),
  once('score-10000','Scores','Stillwater','Score 10,000 in one game.',e=>e.score>=10000,'platinum','crown'),
  counted('total-25000','Scores','High Tide','Score 25,000 over all your games.','total',25000,'silver','arrow-wave-right-up'),
  counted('total-100000','Scores','Spring Tide','Score 100,000 over all your games.','total',100000,'gold','rocket'),
  counted('casts-100','Throwing','Warm Up','Throw 100 stones.','casts',100,'bronze','hand-grab'),
  counted('casts-1000','Throwing','Strong Arm','Throw 1,000 stones.','casts',1000,'silver','barbell'),
  counted('casts-5000','Throwing','Old Hand','Throw 5,000 stones.','casts',5000,'gold','circles'),
  counted('games-10','Games','Regular','Play 10 games to the end.','games',10,'bronze','repeat'),
  counted('games-50','Games','Lakeside Local','Play 50 games to the end.','games',50,'silver','home'),
  counted('games-100','Games','Part of the Lake','Play 100 games to the end.','games',100,'gold','heart'),
  once('eclipse','Secrets','Eclipse','Merge two Moonstones.',e=>e.tier===9,'platinum','sun-moon',true),
  once('skip-merge','Secrets','Stone\'s Throw','Merge a stone that skipped off the water.',e=>!!e.skipped,'silver','target-arrow',true),
  once('bank-shot','Secrets','Bank Shot','Merge a stone on the same throw it knocked against a cliff.',e=>!!e.banked,'bronze','arrow-back-up',true),
  once('close-call','Secrets','Close Call','Merge stones while the waterline glows red.',e=>e.tier!==undefined&&e.red>.6,'gold','alert-triangle',true)
];
// The icons' insides (24 x 24, drawn with lines), by Tabler name.
const ACHIEVEMENT_ICONS={"arrow-bounce":"<path d=\"M10 18h4\" /><path d=\"M3 8a9 9 0 0 1 9 9v1l1.428 -4.285a12 12 0 0 1 6.018 -6.938l.554 -.277\" /><path d=\"M15 6h5v5\" />","mountain":"<path d=\"M3 20h18l-6.921 -14.612a2.3 2.3 0 0 0 -4.158 0l-6.921 14.612\" /><path d=\"M7.5 11l2 2.5l2.5 -2.5l2 3l2.5 -2\" />","wall":"<path d=\"M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12\" /><path d=\"M4 8h16\" /><path d=\"M20 12h-16\" /><path d=\"M4 16h16\" /><path d=\"M9 4v4\" /><path d=\"M14 8v4\" /><path d=\"M8 12v4\" /><path d=\"M16 12v4\" /><path d=\"M11 16v4\" />","meteor":"<path d=\"M21 3l-5 9h5l-6.891 7.086a6.5 6.5 0 1 1 -8.855 -9.506l7.746 -6.58l-1 5l9 -5\" /><path d=\"M7 14.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0\" />","volcano":"<path d=\"M9 8v-1a2 2 0 1 0 -4 0\" /><path d=\"M15 8v-1a2 2 0 1 1 4 0\" /><path d=\"M4 20l3.472 -7.812a2 2 0 0 1 1.828 -1.188h5.4a2 2 0 0 1 1.828 1.188l3.472 7.812\" /><path d=\"M6.192 15.064a2.14 2.14 0 0 1 .475 -.064c.527 -.009 1.026 .178 1.333 .5c.307 .32 .806 .507 1.333 .5c.527 .007 1.026 -.18 1.334 -.5c.307 -.322 .806 -.509 1.333 -.5c.527 -.009 1.026 .178 1.333 .5c.308 .32 .807 .507 1.334 .5c.527 .007 1.026 -.18 1.333 -.5c.307 -.322 .806 -.509 1.333 -.5c.161 .003 .32 .025 .472 .064\" /><path d=\"M12 8v-4\" />","link":"<path d=\"M9 15l6 -6\" /><path d=\"M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464\" /><path d=\"M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463\" />","chevrons-right":"<path d=\"M7 7l5 5l-5 5\" /><path d=\"M13 7l5 5l-5 5\" />","flame":"<path d=\"M12 10.941c2.333 -3.308 .167 -7.823 -1 -8.941c0 3.395 -2.235 5.299 -3.667 6.706c-1.43 1.408 -2.333 3.294 -2.333 5.588c0 3.704 3.134 6.706 7 6.706c3.866 0 7 -3.002 7 -6.706c0 -1.712 -1.232 -4.403 -2.333 -5.588c-2.084 3.353 -3.257 3.353 -4.667 2.235\" />","bolt":"<path d=\"M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11\" />","wind":"<path d=\"M5 8h8.5a2.5 2.5 0 1 0 -2.34 -3.24\" /><path d=\"M3 12h15.5a2.5 2.5 0 1 1 -2.34 3.24\" /><path d=\"M4 16h5.5a2.5 2.5 0 1 1 -2.34 3.24\" />","tornado":"<path d=\"M21 4l-18 0\" /><path d=\"M13 16l-6 0\" /><path d=\"M11 20l4 0\" /><path d=\"M6 8l14 0\" /><path d=\"M4 12l12 0\" />","cloud-storm":"<path d=\"M7 18a4.6 4.4 0 0 1 0 -9a5 4.5 0 0 1 11 2h1a3.5 3.5 0 0 1 0 7h-1\" /><path d=\"M13 14l-2 4l3 0l-2 4\" />","sparkles":"<path d=\"M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6\" />","infinity":"<path d=\"M9.828 9.172a4 4 0 1 0 0 5.656a10 10 0 0 0 2.172 -2.828a10 10 0 0 1 2.172 -2.828a4 4 0 1 1 0 5.656a10 10 0 0 1 -2.172 -2.828a10 10 0 0 0 -2.172 -2.828\" />","hammer":"<path d=\"M11.414 10l-7.383 7.418a2.091 2.091 0 0 0 0 2.967a2.11 2.11 0 0 0 2.976 0l7.407 -7.385\" /><path d=\"M18.121 15.293l2.586 -2.586a1 1 0 0 0 0 -1.414l-7.586 -7.586a1 1 0 0 0 -1.414 0l-2.586 2.586a1 1 0 0 0 0 1.414l7.586 7.586a1 1 0 0 0 1.414 0\" />","pick":"<path d=\"M13 8l-9.383 9.418a2.091 2.091 0 0 0 0 2.967a2.11 2.11 0 0 0 2.976 0l9.407 -9.385\" /><path d=\"M9 3h4.586a1 1 0 0 1 .707 .293l6.414 6.414a1 1 0 0 1 .293 .707v4.586a2 2 0 1 1 -4 0v-3l-5 -5h-3a2 2 0 1 1 0 -4\" />","diamonds":"<path d=\"M10.831 20.413l-5.375 -6.91c-.608 -.783 -.608 -2.223 0 -3l5.375 -6.911a1.457 1.457 0 0 1 2.338 0l5.375 6.91c.608 .783 .608 2.223 0 3l-5.375 6.911a1.457 1.457 0 0 1 -2.338 0\" />","stack-2":"<path d=\"M12 4l-8 4l8 4l8 -4l-8 -4\" /><path d=\"M4 12l8 4l8 -4\" /><path d=\"M4 16l8 4l8 -4\" />","diamond":"<path d=\"M6 5h12l3 5l-8.5 9.5a.7 .7 0 0 1 -1 0l-8.5 -9.5l3 -5\" /><path d=\"M10 12l-2 -2.2l.6 -1\" />","sun":"<path d=\"M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\" /><path d=\"M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7\" />","droplet":"<path d=\"M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602 -2.105 3.262 -5.708 1.566 -8.546l-4.89 -7.26c-.42 -.625 -1.287 -.803 -1.936 -.397a1.376 1.376 0 0 0 -.41 .397l-4.893 7.26c-1.695 2.838 -1.035 6.441 1.567 8.546\" />","flower":"<path d=\"M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" /><path d=\"M12 2a3 3 0 0 1 3 3c0 .562 -.259 1.442 -.776 2.64l-.724 1.36l1.76 -1.893c.499 -.6 .922 -1 1.27 -1.205a2.968 2.968 0 0 1 4.07 1.099a3.011 3.011 0 0 1 -1.09 4.098c-.374 .217 -.99 .396 -1.846 .535l-2.664 .366l2.4 .326c1 .145 1.698 .337 2.11 .576a3.011 3.011 0 0 1 1.09 4.098a2.968 2.968 0 0 1 -4.07 1.098c-.348 -.202 -.771 -.604 -1.27 -1.205l-1.76 -1.893l.724 1.36c.516 1.199 .776 2.079 .776 2.64a3 3 0 0 1 -6 0c0 -.562 .259 -1.442 .776 -2.64l.724 -1.36l-1.76 1.893c-.499 .601 -.922 1 -1.27 1.205a2.968 2.968 0 0 1 -4.07 -1.098a3.011 3.011 0 0 1 1.09 -4.098c.374 -.218 .99 -.396 1.846 -.536l2.664 -.366l-2.4 -.325c-1 -.145 -1.698 -.337 -2.11 -.576a3.011 3.011 0 0 1 -1.09 -4.099a2.968 2.968 0 0 1 4.07 -1.099c.348 .203 .771 .604 1.27 1.205l1.76 1.894c-1 -2.292 -1.5 -3.625 -1.5 -4a3 3 0 0 1 3 -3\" />","scribble":"<path d=\"M3 15c2 3 4 4 7 4s7 -3 7 -7s-3 -7 -6 -7s-5 1.5 -5 4s2 5 6 5s8.408 -2.453 10 -5\" />","moon":"<path d=\"M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008\" />","moon-stars":"<path d=\"M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008\" /><path d=\"M17 4a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2\" /><path d=\"M19 11h2m-1 -1v2\" />","feather":"<path d=\"M4 20l10 -10m0 -5v5h5m-9 -1v5h5m-9 -1v5h5m-5 -5l4 -4l4 -4\" /><path d=\"M19 10c.638 -.636 1 -1.515 1 -2.486a3.515 3.515 0 0 0 -3.517 -3.514c-.97 0 -1.847 .367 -2.483 1m-3 13l4 -4l4 -4\" />","medal":"<path d=\"M12 4v3m-4 -3v6m8 -6v6\" /><path d=\"M12 18.5l-3 1.5l.5 -3.5l-2 -2l3 -.5l1.5 -3l1.5 3l3 .5l-2 2l.5 3.5l-3 -1.5\" />","award":"<path d=\"M6 9a6 6 0 1 0 12 0a6 6 0 1 0 -12 0\" /><path d=\"M12 15l3.4 5.89l1.598 -3.233l3.598 .232l-3.4 -5.889\" /><path d=\"M6.802 12l-3.4 5.89l3.598 -.233l1.598 3.232l3.4 -5.889\" />","trophy":"<path d=\"M8 21l8 0\" /><path d=\"M12 17l0 4\" /><path d=\"M7 4l10 0\" /><path d=\"M17 4v8a5 5 0 0 1 -10 0v-8\" /><path d=\"M3 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\" /><path d=\"M17 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\" />","crown":"<path d=\"M12 6l4 6l5 -4l-2 10h-14l-2 -10l5 4l4 -6\" />","arrow-wave-right-up":"<path d=\"M17 10h4v4\" /><path d=\"M3 12c.887 -1.284 2.48 -2.033 4 -2c1.52 -.033 3.113 .716 4 2s2.48 2.033 4 2c1.52 .033 3 -1 4 -2l2 -2\" />","rocket":"<path d=\"M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3\" /><path d=\"M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3\" /><path d=\"M14 9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\" />","hand-grab":"<path d=\"M8 11v-3.5a1.5 1.5 0 0 1 3 0v2.5\" /><path d=\"M11 9.5v-3a1.5 1.5 0 0 1 3 0v3.5\" /><path d=\"M14 7.5a1.5 1.5 0 0 1 3 0v2.5\" /><path d=\"M17 9.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7l-.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47\" />","barbell":"<path d=\"M2 12h1\" /><path d=\"M6 8h-2a1 1 0 0 0 -1 1v6a1 1 0 0 0 1 1h2\" /><path d=\"M6 7v10a1 1 0 0 0 1 1h1a1 1 0 0 0 1 -1v-10a1 1 0 0 0 -1 -1h-1a1 1 0 0 0 -1 1\" /><path d=\"M9 12h6\" /><path d=\"M15 7v10a1 1 0 0 0 1 1h1a1 1 0 0 0 1 -1v-10a1 1 0 0 0 -1 -1h-1a1 1 0 0 0 -1 1\" /><path d=\"M18 8h2a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-2\" /><path d=\"M22 12h-1\" />","circles":"<path d=\"M8 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\" /><path d=\"M2.5 17a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\" /><path d=\"M13.5 17a4 4 0 1 0 8 0a4 4 0 1 0 -8 0\" />","repeat":"<path d=\"M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3\" /><path d=\"M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3\" />","home":"<path d=\"M5 12l-2 0l9 -9l9 9l-2 0\" /><path d=\"M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7\" /><path d=\"M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6\" />","heart":"<path d=\"M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572\" />","sun-moon":"<path d=\"M9.173 14.83a4 4 0 1 1 5.657 -5.657\" /><path d=\"M11.294 12.707l.174 .247a7.5 7.5 0 0 0 8.845 2.492a9 9 0 0 1 -14.671 2.914\" /><path d=\"M3 12h1\" /><path d=\"M12 3v1\" /><path d=\"M5.6 5.6l.7 .7\" /><path d=\"M3 21l18 -18\" />","target-arrow":"<path d=\"M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\" /><path d=\"M12 7a5 5 0 1 0 5 5\" /><path d=\"M13 3.055a9 9 0 1 0 7.941 7.945\" /><path d=\"M15 6v3h3l3 -3h-3v-3l-3 3\" /><path d=\"M15 9l-3 3\" />","arrow-back-up":"<path d=\"M9 14l-4 -4l4 -4\" /><path d=\"M5 10h11a4 4 0 1 1 0 8h-1\" />","alert-triangle":"<path d=\"M12 9v4\" /><path d=\"M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0\" /><path d=\"M12 16h.01\" />"};
const achievementIcon=(name,size=22)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+ACHIEVEMENT_ICONS[name]+'</svg>';
function blankProgress(){return {found:[],done:{},stats:{skips:0,merges:0,games:0,moons:0,total:0,cliffs:0,casts:0}}}
function loadProgress(){
  const p=blankProgress();
  try{
    const d=JSON.parse(localStorage.getItem(JOURNAL_KEY));
    if(d&&typeof d==='object'){
      if(Array.isArray(d.found))p.found=d.found.map(Boolean).slice(0,STONE_INFO.length);
      if(d.done&&typeof d.done==='object')for(const a of ACHIEVEMENTS)if(Number.isFinite(d.done[a.id]))p.done[a.id]=d.done[a.id];
      if(d.stats&&typeof d.stats==='object')for(const k of Object.keys(p.stats))if(Number.isSafeInteger(d.stats[k])&&d.stats[k]>=0)p.stats[k]=d.stats[k];
    }
  }catch{}
  return p;
}
let progress=loadProgress(),progressDirty=false;
function saveProgress(){progressDirty=false;try{localStorage.setItem(JOURNAL_KEY,JSON.stringify(progress))}catch{}}
// Counts change often (every merge); they are written at most once a second and when
// the page is left. Finds and achievements are written at once.
setInterval(()=>{if(progressDirty)saveProgress()},1000);
addEventListener('pagehide',()=>{if(progressDirty)saveProgress()});
// This game only: whether the waterline has turned red yet, and its merges and skips.
let journalRun={troubled:false,merges:0,skips:0};
function noteRunStart(){journalRun={troubled:false,merges:0,skips:0}}
function noteDanger(red){if(red>.35)journalRun.troubled=true}
function checkAchievements(event){
  const e={...event,s:progress.stats,score,troubled:journalRun.troubled,run:journalRun};
  for(const a of ACHIEVEMENTS){
    if(progress.done[a.id]||!a.check(e))continue;
    progress.done[a.id]=Date.now();saveProgress();
    toast('Achievement unlocked',a.name,null,a);markJournalNew();
  }
}
function noteFound(t){
  if(progress.found[t])return;
  for(let i=progress.found.length;i<t;i++)progress.found[i]=progress.found[i]||false;
  progress.found[t]=true;saveProgress();
  toast('New in your journal',names[t],sprites&&sprites[t]?sprites[t].src:null);markJournalNew();
}
// A merge: tier is the new stone's (names.length for two Moonstones), points what it
// scored, chain its place in the chain, skipped whether either stone had skipped, banked
// whether either knocked against a cliff on this throw.
function noteMerge(tier,points,chain,skipped,red,banked){
  const s=progress.stats;s.merges++;s.total+=points;if(tier===8)s.moons++;journalRun.merges++;progressDirty=true;
  checkAchievements({tier,chain,skipped,red,banked});
}
function noteSkip(count,points){
  const s=progress.stats;s.skips++;s.total+=points;journalRun.skips++;progressDirty=true;
  checkAchievements({});
}
// A stone knocked against a cliff (a real knock, not one leaning on it).
function noteCliff(){progress.stats.cliffs++;progressDirty=true;checkAchievements({})}
// A stone thrown.
function noteCast(){progress.stats.casts++;progressDirty=true;checkAchievements({})}
function noteScore(){checkAchievements({})}
function noteGameOver(){progress.stats.games++;saveProgress();checkAchievements({})}
// Toasts: a small frosted note near the bottom of the screen, one after another. Each stays
// TOAST_TIME ms; an achievement's, which can be tapped to open the journal, ACHIEVEMENT_TOAST_TIME.
const toastQueue=[];let toastShowing=0;
const TOAST_TIME=3400,ACHIEVEMENT_TOAST_TIME=7000;
function toast(label,title,image,feat=null){
  toastQueue.push({label,title,image,feat});showToasts();
}
// On a wide screen they sit at the bottom right, above the buttons; on a narrow one at the
// bottom in the middle, also above the buttons.
function placeToasts(holder){
  const above='footer .audio-controls';
  holder.style.setProperty('--toast-bottom',Math.round(innerHeight-document.querySelector(above).getBoundingClientRect().top+10)+'px');
}
function showToasts(){
  const holder=document.querySelector('#toasts');placeToasts(holder);
  while(toastQueue.length&&toastShowing<3){
    const {label,title,image,feat}=toastQueue.shift(),el=document.createElement('div');
    el.className='toast';
    el.innerHTML=(image?'<img alt="">':feat?'<span class="medal grade-'+feat.grade+'" aria-hidden="true">'+achievementIcon(feat.icon)+'</span>':'<span class="medal" aria-hidden="true">'+MEDAL_SVG+'</span>')+'<div><small></small><b></b></div>';
    if(image)el.querySelector('img').src=image;
    // An achievement's note opens the journal at it.
    if(feat){el.classList.add('link');el.setAttribute('role','button');el.tabIndex=0;el.title='Show in the journal';
      const go=()=>showAchievement(feat.id);el.addEventListener('click',go);el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}})}
    el.querySelector('small').textContent=feat?label+' · '+GRADE_NAMES[feat.grade]:label;el.querySelector('b').textContent=title;
    holder.appendChild(el);toastShowing++;
    requestAnimationFrame(()=>el.classList.add('in'));
    setTimeout(()=>{el.classList.remove('in');el.classList.add('out');
      setTimeout(()=>{el.remove();toastShowing--;showToasts()},450)},feat?ACHIEVEMENT_TOAST_TIME:TOAST_TIME);
  }
}
const MEDAL_SVG='<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="6"/><path d="M9 14.2 7.5 21l4.5-2.5 4.5 2.5-1.5-6.8"/><path d="m12 6.2.9 1.9 2 .2-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.2z"/></svg>';
const LOCK_SVG='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function markJournalNew(){const b=document.querySelector('#journal-open');if(b&&!journalDialog.open)b.classList.add('has-new')}
// The journal itself: a dialog with two pages, the stones and the achievements.
const journalDialog=document.querySelector('#journal'),journalBody=document.querySelector('#journal-body');
let journalTab='stones';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function stoneSrc(t){return sprites&&sprites[t]?sprites[t].src:''}
function openJournal(){
  aim=null;document.querySelector('#journal-open').classList.remove('has-new');
  showJournalTab(journalTab==='stone'?'stones':journalTab);journalDialog.showModal();
}
// Opens the journal's achievements, glides to one and lights it up in its grade's colour.
function showAchievement(id){
  aim=null;document.querySelector('#journal-open').classList.remove('has-new');
  showJournalTab('feats');if(!journalDialog.open)journalDialog.showModal();
  const li=journalBody.querySelector('[data-id="'+id+'"]');if(!li)return;
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Starts from the top a moment after the journal opens, so the glide can be seen.
  setTimeout(()=>{const box=journalBody.getBoundingClientRect(),r=li.getBoundingClientRect();journalBody.scrollTo({top:journalBody.scrollTop+r.top-box.top-(box.height-r.height)/2,behavior:still?'auto':'smooth'})},still?0:120);
  li.classList.add('flash');
}
function showJournalTab(tab,detail){
  journalTab=tab;
  for(const b of journalDialog.querySelectorAll('[role=tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===(tab==='stone'?'stones':tab)));
  const found=STONE_INFO.filter((_,i)=>progress.found[i]).length,done=ACHIEVEMENTS.filter(a=>progress.done[a.id]).length;
  journalDialog.querySelector('[data-tab=stones] span').textContent=found+'/'+STONE_INFO.length;
  journalDialog.querySelector('[data-tab=feats] span').textContent=done+'/'+ACHIEVEMENTS.length;
  journalBody.scrollTop=0;
  // A stone's shadow is a dark version of its own colour (the plain Pebble keeps the
  // neutral one). Amber is darkened less: dark orange reads as brown, not as amber.
  const SHADE_KEEP={4:.78};
  const glow=i=>i?' style="--shade:'+BOUNCE[i].rgb.map((v,k)=>Math.round(v*(SHADE_KEEP[i]||.42)+[10,35,41][k]*.35)).join(' ')+'"':'';
  if(tab==='stones')journalBody.innerHTML='<div class="stone-grid">'+STONE_INFO.map((_,i)=>{
    const known=progress.found[i];
    return '<button class="stone-card'+(known?'':' unknown')+'" data-stone="'+i+'"'+(known?'':' disabled')+' aria-label="'+(known?esc(names[i]):'Not found yet')+'">'+
      '<span class="pic"><img src="'+stoneSrc(i)+'" alt=""'+(known?glow(i):'')+'></span><span class="label">'+(known?esc(names[i]):'???')+'</span><span class="number">'+(i+1)+'</span></button>'}).join('')+'</div>'+
    '<p class="journal-foot">'+(found<STONE_INFO.length?'Merge stones to find the rest.':'Every stone in the lake is in your journal.')+'</p>';
  else if(tab==='stone'){
    const i=detail,s=STONE_INFO[i];
    journalBody.innerHTML='<button class="back" data-back>'+'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>All stones</button>'+
      '<article class="stone-page"><div class="big"><img src="'+stoneSrc(i)+'" alt="'+esc(names[i])+'"'+glow(i)+'></div><div class="text">'+
      '<h3>'+esc(names[i])+'</h3><p class="kind">'+esc(s.kind)+'</p><dl>'+
      [['Made of',s.made],['Hardness (Mohs)',s.hardness],['Colour',s.colour],['Found in',s.found]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+
      s.notes.map(n=>'<p>'+esc(n)+'</p>').join('')+
      '<a class="wiki" href="'+s.wiki+'" target="_blank" rel="noopener">Read more on Wikipedia<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div></article>';
  }
  else{
    let html='',group='';
    for(const a of ACHIEVEMENTS){
      if(a.group!==group){if(group)html+='</ul>';group=a.group;html+='<h4>'+group+'</h4><ul class="feats">'}
      const got=!!progress.done[a.id],hidden=a.secret&&!got;
      const have=a.key?Math.min(a.goal,progress.stats[a.key]):0;
      // Locked ones show their badge dimmed (a secret one only a lock), and the grade.
      html+='<li class="'+(got?'got':'locked')+'" data-id="'+a.id+'" data-grade="'+a.grade+'"><span class="badge grade-'+a.grade+'" aria-hidden="true">'+(hidden?LOCK_SVG:achievementIcon(a.icon))+'</span><div><b>'+(hidden?'???':esc(a.name))+'</b><span class="grade">'+GRADE_NAMES[a.grade]+'</span><span>'+(hidden?'A secret. Keep playing.':esc(a.desc))+'</span>'+
        (a.key&&!got?'<span class="bar"><i style="width:'+(100*have/a.goal).toFixed(1)+'%"></i></span><span class="count">'+have.toLocaleString('en')+' / '+a.goal.toLocaleString('en')+'</span>':'')+
        '</div>'+(got?'<span class="sr">Unlocked</span>':'<span class="sr">Locked</span>')+'</li>';
    }
    journalBody.innerHTML=html+'</ul>';
  }
}
journalDialog.addEventListener('click',e=>{
  const tab=e.target.closest('[role=tab]');if(tab)return showJournalTab(tab.dataset.tab);
  const card=e.target.closest('[data-stone]');if(card&&!card.disabled)return showJournalTab('stone',Number(card.dataset.stone));
  if(e.target.closest('[data-back]'))return showJournalTab('stones');
  if(e.target.closest('#journal-close'))return journalDialog.close();
  // A click on the backdrop (outside the box) closes it.
  if(e.target===journalDialog){const r=journalDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)journalDialog.close()}
});
document.querySelector('#journal-open').addEventListener('click',openJournal);
