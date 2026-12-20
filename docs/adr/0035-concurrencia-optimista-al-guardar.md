# 0035 — Concurrencia optimista al guardar una partida

_Corrección de un fallo visto en producción, fuera de la tabla de bloques._

## Contexto

A veces, el asiento de alguien se marcaba como «ha votado» y, al revelar, su carta salía vacía y su
voto no contaba en el recuento. Cada caso de uso carga la partida entera, la cambia y la guarda, y
`PostgresGameRepository.save()` reescribe el agregado completo: borra rondas y votos y vuelve a
insertar los que tiene la instancia en memoria. Si dos peticiones se cruzan (dos votos casi a la
vez, o un voto y el `timeout_reveal` que todos los clientes mandan al acabar la cuenta atrás), la
segunda en guardar borra lo que guardó la primera. La primera ya había publicado su
`participant_voted`, así que la sala veía un voto que la base de datos ya no tenía, y `round_revealed`
(que se lee de la BD) salía sin él. Con cinco votos lanzados a la vez contra Postgres solo quedaban
dos. Los tests no lo detectaban porque `InMemoryGameRepository` devuelve siempre la misma instancia, y
ahí dos cargas nunca pueden pisarse.

## Decisión

- **`games.version`** (migración `0012`): cada guardado la sube en uno. `save()` hace
  `UPDATE games … WHERE id = ? AND version = <la que se cargó>`; si no actualiza ninguna fila, lanza
  `ConcurrentGameUpdateError` (definido junto al puerto `GameRepository`) y no escribe nada. El
  `UPDATE` bloquea la fila hasta el commit, así que dos guardados a la vez se ordenan ahí y el segundo
  ya no encuentra su versión.
- **La versión no entra en el dominio.** El repositorio guarda en un `WeakMap<Game, number>` con qué
  versión leyó cada instancia: es un detalle de cómo se guarda, no un hecho de negocio, igual que
  `GameVersionTracker`. Una instancia que no está en el mapa es una partida nueva y se inserta; si el
  id ya existía, también es un conflicto.
- **Los casos de uso se repiten enteros** con `retryOnConflict`: cargar → decidir → guardar →
  publicar, hasta 10 intentos. Un intento perdido no ha publicado nada, y el siguiente decide sobre el
  estado nuevo: un voto que llega cuando la ronda ya está revelada falla con `NoOpenRoundError` en vez
  de reabrirla. Pasados los 10 intentos, la API contesta 409 (HTTP) o un mensaje de error (socket).
- **`TimeoutReveal` solo guarda si revela**, como ya hacía `ReconcileAutoReveal`: de las N peticiones
  que llegan al acabar la cuenta atrás, solo la primera tiene algo que guardar.

Descartado: un candado por partida en memoria. Habría evitado los choques sin reintentos, pero
depende de que haya una sola instancia (el solape de instancias durante un despliegue de Render ya lo
rompe), habría que aplicarlo en cada punto de entrada, y no detecta nada si un día falta.

## Consecuencias

- Ningún guardado borra ya en silencio lo que guardó otro. La suite de contrato lo comprueba en los
  dos adaptadores: un guardado sobre una carga antigua, cinco `CastVote` a la vez y votos cruzados con
  dos `TimeoutReveal`, donde todo voto anunciado tiene que salir en el resultado.
- Con toda una mesa votando en el mismo instante hay intentos repetidos (cada uno es una carga y un
  guardado), pero son pocos milisegundos y en cada vuelta al menos uno gana.
- Durante el despliegue, la versión anterior de la API sigue escribiendo sin comprobar ni subir la
  versión. Es el mismo riesgo de antes, limitado al solape.
- `findById` sigue leyendo en varias consultas sin transacción. Para decidir no importa: la versión
  sale de la primera lectura y, si algo cambia después, el guardado se rechaza. Una lectura solo para
  mostrar puede ver una mezcla durante un instante, como antes.
