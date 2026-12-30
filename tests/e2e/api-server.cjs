// The API for the browser suite: the real application on bonbon_test, with one replaced part (the synthetic deposit).
const {existsSync} = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const root = path.resolve(__dirname, '../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (process.env.BONBON_SYNTHETIC_ONLY !== 'true' || new URL(process.env.DATABASE_URL || 'postgresql://none/none').pathname !== '/bonbon_test') {
  console.error('The browser suite writes data: set DATABASE_URL to bonbon_test and BONBON_SYNTHETIC_ONLY=true.');
  process.exit(1);
}
const load = createRequire(path.join(root, 'apps/api/test/x.cjs'));
load('reflect-metadata');
const {Test} = load('@nestjs/testing');
const {ConfigService} = load('@nestjs/config');
const {AppModule} = load('../dist/app.module');
const {configureApp} = load('../dist/bootstrap');
const {DEPOSIT_POLICY} = load('../dist/pricing/deposit-policy');
const {SyntheticDepositPolicy} = load('./synthetic-deposit.cjs');

(async () => {
  const built = await Test.createTestingModule({imports: [AppModule]}).overrideProvider(DEPOSIT_POLICY).useClass(SyntheticDepositPolicy).compile();
  const app = built.createNestApplication({logger: ['error', 'warn', 'log']});
  const config = app.get(ConfigService);
  configureApp(app, config.getOrThrow('WEB_ORIGIN'));
  app.enableShutdownHooks();
  await app.listen(config.getOrThrow('API_PORT'), '127.0.0.1');
})().catch((error) => {console.error('Test API startup failed:', error?.message); process.exit(1);});
