# VHFCoverage

Simulador web de cobertura bidireccional para repetidores VHF. Los cálculos y la lectura de terreno se ejecutan en el navegador. Leaflet y el mapa base de OpenStreetMap requieren conexión a Internet.

## Arranque local

Desde la raíz del repositorio:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Abre http://127.0.0.1:8000. Sitúa el repetidor desde el mapa o escribe sus coordenadas, configura ambos equipos y pulsa **Calcular cobertura**. Cambia de capa para revisar subida, bajada o el menor margen entre ambas. Selecciona una celda para ver sus márgenes. El CSV incluye una fila por centro de celda.

## Modelo

Sin archivos de terreno, el programa calcula pérdida en espacio libre. Con teselas SRTM de 1201 × 1201 o 3601 × 3601 muestras, estima también la difracción por el obstáculo dominante, con curvatura terrestre efectiva de 4/3 y perfiles muestreados a intervalos de hasta 90 m. Carga los archivos HGT descomprimidos con sus nombres originales, por ejemplo, N40W005.hgt. Las trayectorias con teselas ausentes o huecos de elevación se marcan sin datos.

Cada enlace resta al nivel recibido el umbral RX del extremo correspondiente. La ganancia introducida en cada extremo debe incluir las pérdidas de su instalación. El porcentaje calcula la proporción de las celdas evaluadas que alcanzan el margen exigido y se muestra junto al número de celdas evaluadas. La estimación no incorpora ITM, edificios, vegetación ni interferencia explícita.
