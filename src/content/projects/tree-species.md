---
title: Tree species from drone imagery
tagline: Recognising tree species in drone photos of a Japanese mountain forest, and measuring its biodiversity.
summary: A pipeline that identifies tree species from drone images and computes the biodiversity of the area, with over 98% accuracy on 9 species. Built during an exchange with Yamagata University, Japan.
stack: [Python, PyTorch, torchvision]
order: 3
featured: true
links:
  code: https://github.com/marco-conciatori-public/tree_classification
image: ./tree-species.jpg
imageAlt: Drone orthomosaic of a forest study site on the Zao Mountains in autumn, seen from above, with tree crowns in green, yellow, orange and red.
---

The model classifies small patches, each covering 2 × 2 m of ground, by fine-tuning pre-trained networks (ResNet, RegNet, ConvNeXt, Swin Transformer). The same model then maps the area each species covers across a whole orthomosaic, and the pipeline computes three biodiversity indexes (species richness, Gini-Simpson, Shannon-Wiener). A custom metric measures performance on large aerial maps.

The work led to two papers in *Remote Sensing* (2024).
