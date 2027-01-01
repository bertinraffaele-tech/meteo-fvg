# Tarocco Meteo

App meteo da installare sul telefono: previsioni ora per ora con una sola stima ricavata da tre modelli, bollettino e stazioni OSMER, radar della pioggia e nuvole.

- `npm run osmer` scarica bollettino e stazioni; `npm start` apre l'app su http://localhost:8080; `npm test` esegue i test.
- `.github/workflows/pubblica.yml` ogni ora aggiorna i dati OSMER e pubblica l'app su GitHub Pages (Settings → Pages → Source: GitHub Actions).

## Come nasce la stima
Temperatura e millimetri sono la media dei modelli; pioggia sì o no va a maggioranza. Si usano ICON-2I, ICON-D2 ed ECMWF finché coprono il giorno, poi ICON-EU, ICON e GFS.

## Fonti
Open-Meteo (CC BY 4.0, uso non commerciale), ARPA FVG – OSMER (CC BY 4.0), Radar-DPC della Protezione Civile (Italia, CC BY-SA 4.0) e RainViewer (uso personale), EUMETSAT, openpolis, Natural Earth. Librerie: Leaflet, Figtree.
