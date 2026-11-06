# SeguimentJaCat

Projecte de captura i visualització de les estadístiques dels enllaços de ja.cat.

## Flux de dades

1. Enganxa la còpia de ja.cat a la pestanya `Buidat` del full «Seguiment de ja.cat».
2. En enganxar la taula a partir de la cel·la A1, el full importa les dades a `Historial` i buida `Buidat` quan la importació s'ha completat. També es pot executar des del menú «Seguiment ja.cat».
3. El dashboard mostra el creixement observat, els acumulats, l’evolució per captura/setmana/mes, els 12 enllaços més visitats i les categories. Permet comparar fins a vuit enllaços. La taula completa es pot cercar i ordenar; desplegant un nom es veuen els recomptes i els canvis de cada captura.

La categoria es dedueix de la URL de destinació (`edu-apps`, `util-apps`, `jocs`, `web`; la resta, «Altres»).

Cada fila s’identifica per l’URL escurçada normalitzada (sense protocol, `www`, barra final ni paràmetres). L’ordre de les files de `Buidat` no intervé; `Historial` queda ordenat per app i àlies. Els enllaços nous s’afegeixen, les files omeses conserven les dades del dia i una URL duplicada provoca un avís sense buidar `Buidat`.

Els acumulats utilitzen l’últim recompte conegut fins al final del període. El creixement només suma diferències observades: el primer recompte d’un enllaç és una base i les baixades de comptador s’exclouen. Si les captures estan separades per diversos dies, el canvi correspon a tot l’interval i s’atribueix a la captura final. Les setmanes comencen dilluns. Els càlculs s’executen al navegador; els gràfics usen Apache ECharts carregat des de jsDelivr.

El període inclou tots dos dies extrems. Les primeres observacions dels enllaços nous poden fer augmentar l’acumulat sense comptar com a creixement mesurat. Un valor buit no és zero. El tauler informa dels recomptes invàlids, les baixades i la cobertura del dia final. La selecció d’enllaços només afecta la comparació del gràfic; els filtres de dates i categories afecten tot el tauler. La cerca i l’ordenació afecten només la taula.

## Correcció de l’historial antic

L’importador antic convertia dates natives en textos `Mon Oct 19 ...` en tornar a escriure la capçalera. El lector només reconeixia `dd/MM/yyyy`, de manera que descartava captures vàlides. Ara es reconeixen dates natives, ISO, catalanes i aquests textos antics. La propera importació normalitza les capçaleres i les desa com a text per evitar que torni a passar. Les captures del mateix dia actualitzen la mateixa columna: es conserva una observació diària, no un historial intradiari.

També es retira el text «Edita» que queda enganxat a les destinacions copiades, es recalculen els noms i es distingeixen noms coincidents amb l’àlies. La lectura recupera les dades antigues sense reescriure els recomptes del full. Un bloqueig evita dues importacions simultànies i es força l’escriptura abans de buidar l’origen.

## Accés i privacitat

El dashboard és una app web d'Apps Script desplegada perquè només el compte que la publica hi tingui accés (`MYSELF`). L'enllaç és al menú web, però Google n'exigeix l'inici de sessió al compte autoritzat.

## Desenvolupament

- Apps Script: `Code.js`, `Dashboard.html` i `appsscript.json`.
- Icones: `icon.svg` i `favicon.svg`; el favicon del menú principal és a l'arrel del repositori.
- Gestiona els fitxers d'Apps Script amb `clasp` des d'aquesta carpeta. El fitxer local `.clasp.json` no es publica al repositori.
- Proves: `node tests.cjs`. Verifiquen dates, zeros, recomptes invàlids, importacions repetides, files omeses, duplicats, noms, intervals inclusius i reinicis de comptador.
- `.claspignore` limita la sincronització als tres fitxers d’Apps Script. Les dades reals de verificació i les previsualitzacions queden a `.local/`, excloses de Git i de clasp.
