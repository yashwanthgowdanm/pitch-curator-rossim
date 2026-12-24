# Design review

What the first idea got right, what changed, and what still needs proving.

## Kept

- **Low, sideways light.** It works. In the simulator an overhead lamp found 22% of the damage; one low strip found nearly all of it.
- **Lawnmower survey, tamper on a slide, rear roller, ROS 2.**

## Changed

| First idea | Now | Why |
|---|---|---|
| One LED strip | Two facing strips, flashed in turn | One strip cannot tell a stain from a shadow. It gave about 7 false alarms per pitch; two gave none. Its sensitivity is also hard to set: at 0.15 it works, at 0.10 grass and soil texture swamp it. |
| Shadows locate damage | Shadows locate, a laser line measures | Shadows do not give a fill volume. Guessing the depth left about half the damaged area behind. |
| Solenoid tamper | Motor and cam | A solenoid big enough to pack clay is heavy and overheats. |
| Nozzle for binding clay | Auger, brush and mist | Damp loam clogs a plain nozzle, and fill needs a clean, damp hole to bond. |
| Heavy roller as a main tool | Light roller for finishing | See below. |
| Turning at each lane end | Four steered wheels, sliding sideways off the pitch | Turning on the spot scuffs clay. |
| Repair anything, any time | Three jobs: full, end of day, survey only | Match rules limit what may be done to a pitch. |
| No soil check | Refuses to repair outside 12 to 30% moisture | Clay that is too dry or too wet will not pack. |

One caution: with 40% daylight leaking in, two strips at the standard setting found 93%, against 97% for one strip. Lowering the darkness threshold to 0.15 recovers most of that, so a good skirt or a daylight check matters.

I also tried four strips. They did worse than two, because grass throws shadows in more directions.

## Things to know before you pitch this

**The roller cannot replace a real one.** The Grounds Management Association suggests a 1.5 to 3 tonne roller for cricket pitches [1]. This robot puts about 60 kg on its roller. In the simulator, rolling made no difference to the damaged area. Consider dropping it from version one: that saves 22 kg and half the mission time.

**The field is not empty.** US patents 11,696,535 and 12,239,055 describe autonomous vehicles that find and repair damaged turf [2][3]. I found no robot made for cricket pitches in a short search. That is not a patent search, so do a proper one before you claim novelty or sell anything.

**Match rules matter.** In men's Tests, rolling during a match is limited to set times of up to 7 minutes, and bowlers' footholes are repaired after each day's play [4]. The "end of a day's play" job follows that pattern. Other competitions differ. The groundstaff and umpires decide.

**Moisture is the hard part.** Cranfield University research found the best rolling moisture was 22 to 24% depending on roller weight [5]. The robot uses 22% as its target. The 12% and 30% limits are my assumption.

## What the simulator leaves out

- Hairline cracks: the surface has 1 cm cells.
- Real grass. Stubble here is a simple random texture.
- Dead-straight cracks in line with both strips. They would throw little shadow. If real pitches show this, use four strips.
- How well fill bonds, shrinks and cracks as it dries.
- Bounce from hardness, grass or spin. Only surface slope is used.
- Wheel slip, position error and stop-and-go. The web robot photographs while moving. The ROS version stops for each photo, so its survey will take longer.

## Suggested order of work

1. **Light hood on a hand-pushed frame.** Photograph 50 real marks and 50 stains. Go on if it finds at least 90% of the marks with fewer than 5 false alarms per pitch.
2. **Hand-tool repairs** with matching loam at three moisture levels. Check after a week of drying and after ball drops.
3. **Tool carriage on a bench**, with the laser.
4. **Drive base**, first on grass beside the square.
5. **A practice pitch**, with the groundstaff present.

## Research angle

A tighter title than the first one: *Two-direction raking light for finding cricket pitch damage: false alarms from stains, grass and stray light.* Step 1 above is the experiment, and it needs no robot.

## Sources

1. Grounds Management Association, [Why do we roll cricket pitches?](https://resources.thegma.org.uk/node/959)
2. [US 11,696,535](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11696535)
3. [US 12,239,055](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12239055)
4. ICC, [Men's Test Match Clause 9](https://www.icc-cricket.com/news/mens-test-match-clause-9-preparation-and-maintenance-of-the-playing-area)
5. Cranfield University, [thesis on rolling cricket pitches](https://dspace.lib.cranfield.ac.uk/handle/1826/3369?show=full)
