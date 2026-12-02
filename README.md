# VHFCoverage

Simulador web de cobertura bidireccional para repetidores VHF. Los cálculos y la lectura de terreno se ejecutan en el navegador. Leaflet y el mapa base de OpenStreetMap requieren conexión a Internet.

## Arranque local

Desde la raíz del repositorio:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Abre http://127.0.0.1:8000. Arrastra el marcador del repetidor en el mapa o escribe sus coordenadas, configura ambos equipos y pulsa **Calcular cobertura**. Cambia de capa para revisar subida, bajada o el menor margen entre ambas. El radio de estudio delimita la cuadrícula. La escala de colores muestra los márgenes dentro de ella. La capa de pérdida por relieve muestra la mayor pérdida adicional por difracción de los dos enlaces. Selecciona una celda para consultar las pérdidas desglosadas y los márgenes en dB. El CSV incluye una fila por centro de celda con el mismo desglose.

## Modelo

Por defecto, el navegador descarga los datos abiertos de [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) en formato Terrarium. Se elige un zoom de hasta 12 en función de la extensión, con un máximo de 64 teselas por cálculo. La resolución efectiva depende de la fuente y el zoom. Con un modelo de elevación, se estima la difracción por el obstáculo dominante con curvatura terrestre efectiva de 4/3 y perfiles muestreados a intervalos de hasta 90 m. También puedes elegir espacio libre o cargar teselas SRTM de 1201 × 1201 o 3601 × 3601 muestras. Carga los archivos HGT descomprimidos con sus nombres originales, por ejemplo, N40W005.hgt. Las trayectorias con teselas ausentes o huecos de elevación se marcan sin datos.

Cada enlace resta al nivel recibido el umbral RX del extremo correspondiente. La ganancia introducida en cada extremo debe incluir las pérdidas de su instalación. El porcentaje calcula la proporción de las celdas evaluadas que alcanzan el margen exigido y se muestra junto al número de celdas evaluadas. La estimación no incorpora ITM, edificios, vegetación ni interferencia explícita.
