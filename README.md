# NT Bot

Bot de Telegram con dos menús:
- Usuario normal: comprar tokens, canjear tokens, ver balance.
- Owner: menú especial para dar tokens, revisar solicitudes y ver usuarios.

## Funciones incluidas
- Menú bonito con botones inline.
- Balance por usuario.
- Compra de tokens (crea una solicitud en base de datos).
- Canje de tokens (descuenta saldo y registra solicitud).
- Panel diferente para owner.
- El owner puede regalar/dar tokens a cualquier usuario.
- Base de datos externa por variable `MONGODB_URI`.

## Requisitos
- Node.js 18+
- Un bot creado con BotFather
- Una base MongoDB

## Instalación
```bash
npm install
cp .env.example .env
```

Edita `.env` con tus datos reales.

## Ejecutar
```bash
npm start
```

## Flujo recomendado
1. El usuario entra con `/start`.
2. Ve su balance y el menú principal.
3. Puede comprar tokens (se registra la solicitud).
4. Puede canjear tokens (se descuentan y se guarda el canje).
5. El owner entra y ve un panel distinto.
6. El owner puede dar tokens con el botón de admin.

## Notas
- Si quieres conectar pagos reales luego, puedes usar la colección `purchase_requests`.
- Si quieres cambiar a MySQL o PostgreSQL, se puede adaptar la capa de modelos.
