---
title: Tree species from drone imagery
tagline: Recognising tree species in drone photos of a Japanese mountain forest, and measuring its biodiversity.
summary: 'A pipeline that recognises tree species in drone photos of a mountain forest and estimates its biodiversity: 99.2% accuracy on five species, and 90.6% on nine species at sites the model had never seen. Built during an exchange with Yamagata University, Japan.'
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

The pictures above are orthomosaics: many drone photos stitched into one map of the ground, here at about 2 cm per pixel. They show eleven forest plots on the Zao Mountains, each about 50 m on a side, photographed in autumn, when the species show their autumn colours. On each plot, forestry experts of the Yamagata team marked every tree of five species by hand, checking the hardest ones in the field: those are the dots.

## How the model sees a forest

The model never looks at a whole plot. It looks at patches of 2 × 2 m of ground (about 100 × 100 pixels) and says which species each one shows. It is a network pre-trained on everyday photos (ImageNet) and fine-tuned on these forests: about 5,300 labelled patches, a tenth of them kept aside for testing. I tried four architectures, ResNet, RegNet, ConvNeXt and Swin Transformer, and the demo has one of each. On test patches, which they never saw in training, the best runs reach 97.9% (ResNet, RegNet) and 99.2% (ConvNeXt, Swin Transformer) accuracy.

That is the easy setting: five species, and test patches from the same sites, in the same proportions, as the training ones. In the hard one, all nine species, training on some sites and testing on another, the Swin Transformer still gets 90.6% of the patches right, but the rare species suffer: some get mistaken for fir, which is by far the most common tree, and now and then the model "finds" a species that isn't there at all.

To map a whole plot, the same model slides across it: for the demo, one metre at a time, so every square metre is seen by four overlapping patches and the map shows their average. The models in the demo know the five species of these plots, so they give one of them to every patch, gaps and dead trees included. Click a species in the legend to see how sure the model is about it, square by square.

The marked trees come from the same sites as the training patches, and some of them may have been among those patches, so the demo's score on them shows that the map lines up with the forest, but it isn't a test result.

## Biodiversity

From the species of the trees, three indexes describe how diverse a piece of forest is. *Species richness* counts the species. *Gini–Simpson* is the chance that two trees picked at random are of different species. *Shannon–Wiener* (in bits) grows both with the number of species and with how evenly the trees are spread among them. The demo computes them on the marked trees inside the area you select, twice: with their real species and with the species the model gives them. Where the model is right, the two columns match.

The plots climb the mountain, from 1,337 m to 1,475 m, and biodiversity falls on the way up: beech, common on the lowest plots, is gone above plot 6, fir goes from under half of the trees to over nine in ten, and Gini–Simpson drops from about 0.7 to about 0.1. Switch plots to watch it happen. The model's estimates followed: in the easy setting they matched species richness on all eleven plots and the other two indexes exactly on seven. In the hard one, measured on whole sites, they were off by 6% (Gini–Simpson) and 14% (Shannon–Wiener) on average.

To evaluate whole maps rather than single patches, the pipeline compares the map of each species with the real one, pixel by pixel. The work led to two papers in *Remote Sensing* (2024); the first, [Plant Species Classification and Biodiversity Estimation from UAV Images with Deep Learning](https://doi.org/10.3390/rs16193654), has the full results and is open access.
