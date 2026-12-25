---
title: Visitor and wildlife counting
tagline: Counting visitors (people, bikes, cars) and wildlife in park camera footage, for an EU project.
summary: Computer vision software for the EU project HUMANITA that counts visitors (people, bicycles, cars) and wildlife in camera footage from protected areas. The counts go to the project's central database, where they feed an analysis of tourism's environmental impact.
stack: [Python, YOLO, OpenCV]
order: 4
demo: visitor-counting
links:
  site: https://www.interreg-central.eu/projects/humanita/
  code: https://github.com/marco-conciatori-public/video_object_count
image: ./visitor-counting.jpg
imageAlt: Frame from a park camera in a misty conifer forest. A wolf walks past a tree trunk, inside a yellow detection box labelled "animal 0.94".
---

HUMANITA (Interreg Central Europe, 2023–2026) studied how tourism affects protected areas. The software runs YOLO object detection on the park cameras' footage and counts, by type, the objects that cross a line in the frame.

The same software also counted wildlife. The cameras stand in remote places and their data were collected only once a month, so detection decides when they record: footage is saved only when there is something to film, which saves battery and memory. The picture is a frame from one of the parks' test videos, with the detection drawn on it.
