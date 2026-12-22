---
title: Mantis drafts Magic
tagline: 'Teaching Mantis to sit in on a Magic: the Gathering cube draft. It reads the cards on the table, picks one and says it out loud.'
summary: 'Mantis as a player in a Magic: the Gathering cube draft. The others lay its pack on a mat in front of it; the robot reads every card with its camera, picks one, shows it on its screen and says it out loud. Work in progress.'
kind: side
stack: [Python, OpenCV]
order: 10
image: ./magic-draft.jpg
imageAlt: "Mantis seen from above: its green robot arm reaches over a mat with fifteen Magic cards laid out in a grid, and its touch screen shows the cards it has recognised."
links:
  code: https://github.com/marco-conciatori-public/mtg_cube_draft
---

In a cube draft each player opens a pack, keeps one card and passes the rest on, round after round, then builds a deck from what they kept. Mantis takes a seat: the players lay its pack face-up on a printed mat and tap LOOK on its touch screen. The robot photographs the mat with the camera on its arm, recognises every card, picks one, shows it on the screen and says it ("I pick Sol Ring"). The humans move the cards; the robot never touches one.

![Mantis's touch screen during a draft: the fifteen cards of the pack, each outlined in green once recognised, and on the right its pick, Sol Ring, with the next best cards.](./magic-draft-screen.jpg)

Recognition uses no neural network. Markers printed at the corners of the mat give a flat, top-down view of it, and each card is matched by perceptual hashing against the images of the cube's own cards, about 2,000 of them for its 540 cards. When the cube list changes, the image database is rebuilt in seconds; there is no model to retrain. On the test photographs it named 152 of 155 cards and got none wrong; from the robot's drafting pose it reads a full pack of 15 in about 3 seconds.

For now it picks by a ranking of the cube's cards, with a small bonus for the colours it has been drafting. Next is CubeCobra's own draft model, which already runs on the PC with nothing but numpy.
