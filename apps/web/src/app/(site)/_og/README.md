# Font dell'immagine di condivisione

`opengraph-image.tsx` disegna l'immagine con `next/og`, che legge solo TrueType: i font della
pagina sono WOFF2. Questi file sono sottoinsiemi (lettere latine, cifre, ’ e poca punteggiatura)
scaricati da Google Fonts il 30 novembre 2026 con l'API `css2` e il parametro `text`:

| File                                 | Famiglia                   | Istanza           |
| ------------------------------------ | -------------------------- | ----------------- |
| `bricolage-grotesque-700.ttf`        | Bricolage Grotesque        | opsz 96, peso 700 |
| `atkinson-hyperlegible-next-400.ttf` | Atkinson Hyperlegible Next | peso 400          |
| `atkinson-hyperlegible-next-700.ttf` | Atkinson Hyperlegible Next | peso 700          |

Entrambe le famiglie sono distribuite con la SIL Open Font License 1.1
(<https://openfontlicense.org>); il testo della licenza e i copyright sono nella tabella `name`
di ogni file. Se l'immagine usa una lettera nuova (per esempio una vocale accentata maiuscola),
riscaricare il sottoinsieme con quella lettera nel parametro `text`.
