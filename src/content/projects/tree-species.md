---
title: Tree species from drone imagery
tagline: Recognising tree species in drone photos of a Japanese mountain forest, and measuring its biodiversity.
summary: A pipeline that identifies tree species from drone images and computes the biodiversity of the area, with over 98% accuracy on 9 species. Built during an exchange with Yamagata University, Japan.
stack: [Python, PyTorch, torchvision]
order: 3
demo: tree-species
featured: true
links:
  code: https://github.com/marco-conciatori-public/tree_classification
image: ./tree-species.jpg
imageAlt: Drone orthomosaic of a forest study site on the Zao Mountains in autumn, seen from above, with tree crowns in green, yellow, orange and red.
---

## The photos

The pictures above are orthomosaics: many drone photos stitched into one map of the ground, here at about 2 cm per pixel. Each shows a forest plot on the Zao Mountains, in autumn.

## How the model sees a forest

The model never looks at a whole plot. It looks at patches of 2 × 2 m of ground (95 × 95 pixels) and says which species each one shows. It is a network pre-trained on everyday photos (ImageNet) and fine-tuned on patches of these forests; I tried four architectures, ResNet, RegNet, ConvNeXt and Swin Transformer, and all four are in the demo. On test patches they reach between 97.9% (ResNet-50, RegNet) and 99.2% (Swin Transformer) accuracy.

To map a whole plot, the same model slides across it: for the demo, one metre at a time, so every square metre is seen by four overlapping patches and the map shows their average. The models in the demo know the five species of these plots, so they give one of them to every patch, gaps and dead trees included. Click a species in the legend to see how sure the model is about it, square by square.

## Biodiversity

From the species of the trees, three indexes describe how diverse a piece of forest is. *Species richness* counts the species. *Gini–Simpson* is the chance that two trees picked at random are of different species. *Shannon–Wiener* (in bits) grows both with the number of species and with how evenly the trees are spread among them. The demo computes them on the known trees inside the area you select, twice: with their real species and with the species the model gives them. Where the model is right, the two columns match.

To evaluate whole maps rather than single patches, the pipeline compares the map of each species with the real one, pixel by pixel. The work led to two papers in *Remote Sensing* (2024).
