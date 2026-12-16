import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Graceful shutdown - port'u düzgün serbest bırak
  app.enableShutdownHooks();

  const shutdown = async (signal: string) => {
    console.log(`\n${signal} received, shutting down gracefully...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  configureApp(app);

  const config = new DocumentBuilder()
    .setTitle('VoidDex API')
    .setDescription('PrivacyFi Aggregator - Privacy routing for DeFi')
    .setVersion('0.1.0')
    .addBearerAuth()
    .addTag('auth', 'Authentication endpoints')
    .addTag('privacy', 'Privacy routing endpoints')
    .addTag('protocols', 'Protocol information')
    .addTag('transactions', 'Transaction management')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  const port = process.env.API_PORT || 3013;
  await app.listen(port);

  console.log(`
  ╔═══════════════════════════════════════════════════════════╗
  ║                                                           ║
  ║   ██╗   ██╗ ██████╗ ██╗██████╗     ██████╗ ███████╗██╗  ██╗║
  ║   ██║   ██║██╔═══██╗██║██╔══██╗    ██╔══██╗██╔════╝╚██╗██╔╝║
  ║   ██║   ██║██║   ██║██║██║  ██║    ██║  ██║█████╗   ╚███╔╝ ║
  ║   ╚██╗ ██╔╝██║   ██║██║██║  ██║    ██║  ██║██╔══╝   ██╔██╗ ║
  ║    ╚████╔╝ ╚██████╔╝██║██████╔╝    ██████╔╝███████╗██╔╝ ██╗║
  ║     ╚═══╝   ╚═════╝ ╚═╝╚═════╝     ╚═════╝ ╚══════╝╚═╝  ╚═╝║
  ║                                                           ║
  ║   PrivacyFi Aggregator API                                ║
  ║   Running on: http://localhost:${port}                      ║
  ║   Swagger:    http://localhost:${port}/docs                 ║
  ║                                                           ║
  ╚═══════════════════════════════════════════════════════════╝
  `);
}

bootstrap();
