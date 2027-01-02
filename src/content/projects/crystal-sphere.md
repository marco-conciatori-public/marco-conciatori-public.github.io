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

<figure>
  <video controls muted playsinline preload="none" width="1920" height="1080" poster="/videos/crystal-sphere.webp" src="https://res.cloudinary.com/dywsmv4ow/video/upload/v1798856280/crystal_sphere_red_corner_sp40gj.mp4" aria-label="The script uncovers the tiles in three rounds, and the finished map appears at the end"></video>
  <figcaption>The whole process at its real speed, with the finished map at the end.</figcaption>
</figure>

It clicks by screen position and recognises where the game is by comparing screenshots with reference images, so it has to be calibrated to your screen first. It works for me, but it isn't polished for other people to use.
