---
title: Crystal Sphere script
tagline: A script that plays one event of Slay the Spire 2 for me and shows the whole hidden map before I choose.
summary: A script that reveals every tile of the Crystal Sphere event in Slay the Spire 2, without committing to anything, and stitches the screenshots into one picture of the whole map.
kind: side
stack: [Python, PyAutoGUI]
order: 11
links:
  code: https://github.com/marco-conciatori-public/crystal_sphere
---

Crystal Sphere is an event in Slay the Spire 2: a round grid of 11 × 11 hidden tiles, of which you uncover only a few. The script uncovers five, takes a screenshot, then saves, quits and continues, which puts the event back as it was. Three rounds (5 + 5 + 4 tiles) cover the whole grid, and the screenshots are stitched into one picture of it. Then the script stops back at the start of the event and I play it myself, knowing what is under every tile.

It clicks by screen position and recognises where the game is by comparing screenshots with reference images, so it has to be calibrated to your screen first. It works for me, but it isn't polished for other people to use.
