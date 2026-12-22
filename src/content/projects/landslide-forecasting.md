---
title: Landslide forecasting
tagline: My PhD. Neural networks that forecast how a landslide will move in the near future, from its monitoring data.
summary: My PhD thesis. Neural networks that forecast the near-future behaviour of landslides from monitoring data, for early warning systems.
stack: [Python, PyTorch]
order: 2
featured: true
links:
  code: https://github.com/marco-conciatori-public/ml_algorithms_evaluation
image: ./landslide-forecasting.jpg
imageAlt: A landslide monitoring station on a hillside among olive trees, a grey data-logger box and a small solar panel on a pole, with a cable running into the ground.
---

Most of the monitoring data was collected by [ASE (Advanced Slope Engineering)](https://www.aseltd.eu/en/). The models take several monitored quantities at once: displacement, water level, rainfall and atmospheric pressure. Along the way I tested different network architectures, designed a loss function and evaluation metrics for the problem, balanced and augmented the data, and converted the time series into images so that image-classification networks could be used on them.

The public code is the evaluation method, published in *Computers & Geosciences* (2024): metrics computed from the confusion matrix, which work for both classification and regression models (regression outputs are binned with thresholds), so different kinds of model can be compared on the same terms.
