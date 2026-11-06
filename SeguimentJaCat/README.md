# SeguimentJaCat

Projecte de captura i visualització de les estadístiques dels enllaços de ja.cat.

## Flux de dades

### Captura automàtica (recomanada)

1. Al full «Seguiment de ja.cat», menú «Seguiment ja.cat» › «Configura la clau de ja.cat…». La clau es valida contra l’API i es desa a les propietats privades de l’script (mai al full ni al codi).
2. «Activa la captura diària»: un activador consulta cada dia cap a les 23:30 `GET /urls` (paginat) i `GET /info/{id}` de cada enllaç, i desa els clics a `Historial`. Les consultes van en lots de 4 per segon per respectar el límit de 5 peticions per segon; els `429` es reintenten.
3. La captura també escriu la pestanya `Detalls API` (id, data de creació, últim clic i estat). El dashboard la fa servir per detectar enllaços adormits.
4. «Captura ara des de l’API» (menú o botó del dashboard) fa una captura immediata. «Desactiva les automatitzacions» elimina els activadors.

### Captura manual (alternativa)

1. Enganxa la còpia de ja.cat a la pestanya `Buidat` a partir de la cel·la A1.
2. El full importa les dades a `Historial` i buida `Buidat` quan la importació s'ha completat. També es pot executar des del menú.

### Dashboard

- Creixement observat, acumulats, mitjana de clics per dia i evolució per captura, setmana o mes (acumulats, nous o per dia).
- Els 12 enllaços més visitats, categories, més creixement i comparació de fins a vuit enllaços.
- **Esdeveniments**: anotacions amb data (p. ex. «Compartit a Classroom de 3r B»), opcionalment lligades a un enllaç. Es marquen amb una línia al gràfic d’evolució i es desen a la pestanya `Esdeveniments`, on també es poden editar.
- **Enllaços adormits**: actius sense cap clic en 30 dies, segons l’últim clic que dona l’API.
- Taula cercable i ordenable (també per clics per dia) amb l’últim clic i exportació CSV del període i filtres actuals (separador «;», compatible amb Excel i Sheets).
- Mode clar i fosc (segueix el sistema; el botó ◐ el canvia i el recorda en aquest navegador).
- Adaptació a la pantalla com `edu-apps/Equacions`: en ordinador, la pàgina s’escala uniformement a partir de 1440 × 860 px útils (mínim 75 %) i es recalcula en redimensionar. En mòbil i tauleta es manté la disposició responsiva. Les coordenades del ratolí dels gràfics es corregeixen perquè ECharts no gestiona el `zoom` de CSS.

### Resum setmanal

«Activa el resum setmanal per correu» envia cada dilluns cap a les 8 h, al compte propietari, els clics nous dels últims 7 dies, les apps que més han crescut, els esdeveniments i els enllaços adormits.

La categoria es dedueix de la URL de destinació (`edu-apps`, `util-apps`, `jocs`, `web`; la resta, «Altres»).

Cada fila s’identifica per l’URL escurçada normalitzada (sense protocol, `www`, barra final ni paràmetres). L’ordre de les files de `Buidat` no intervé; `Historial` queda ordenat per app i àlies. Els enllaços nous s’afegeixen, les files omeses conserven les dades del dia i una URL duplicada provoca un avís sense buidar `Buidat`.

Els acumulats utilitzen l’últim recompte conegut fins al final del període. El creixement només suma diferències observades: el primer recompte d’un enllaç és una base i les baixades de comptador s’exclouen. Si les captures estan separades per diversos dies, el canvi correspon a tot l’interval i s’atribueix a la captura final. Les setmanes comencen dilluns. «Per dia» divideix el creixement pels dies que separen la captura anterior de l’última del grup. Els càlculs s’executen al navegador; els gràfics usen Apache ECharts carregat des de jsDelivr.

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
- Proves: `node tests.cjs`. Verifiquen dates, zeros, recomptes invàlids, importacions repetides, files omeses, duplicats, noms, intervals inclusius, reinicis de comptador, la captura de l’API simulada (paginació, `429`, `401`, estat inactiu, hores UTC), els esdeveniments, el resum setmanal, els clics per dia, els enllaços adormits i el CSV. Si hi ha `.local/history.json`, també generen `.local/preview.html` per revisar el dashboard amb dades reals.
- `.claspignore` limita la sincronització als tres fitxers d’Apps Script. Les dades reals de verificació i les previsualitzacions queden a `.local/`, excloses de Git i de clasp.
