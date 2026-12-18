import { createTemperatureServer } from './app.js';

const port = Number(process.env.PORT || 8081);
const server = createTemperatureServer();

server.listen(port, '0.0.0.0', () => {
  console.log(`Temperature API listening on port ${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close());
}
