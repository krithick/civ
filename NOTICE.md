# Sources of the Earth map

`src/engine/earthdata.ts` is derived from the following. See `scripts/earth.py`.

- **Natural Earth** 1:50m countries, land, lakes, rivers and populated places. Public domain. https://www.naturalearthdata.com
- **Terrain Tiles** by Mapzen, hosted in the Registry of Open Data on AWS, https://registry.opendata.aws/terrain-tiles/. They combine, among others: ETOPO1 (U.S. National Oceanic and Atmospheric Administration), GMTED2010 and SRTM (courtesy of the U.S. Geological Survey), ArcticDEM (DEMs provided by the Polar Geospatial Center), and national data credited at https://github.com/tilezen/joerd/blob/master/docs/attribution.md
- **Koeppen-Geiger climate zones** after Kottek, Grieser, Beck, Rudolf and Rubel (2006) and Rubel, Brugger, Haslinger and Auer (2017), http://koeppen-geiger.vu-wien.ac.at, by way of the Python package kgcpy:

```
BSD 3-Clause License

Copyright (c) 2022, CWRU SDLE LAB
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
