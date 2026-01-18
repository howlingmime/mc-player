import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import { loadConfig } from './config/index.js';
import { createLLMProvider } from './llm/index.js';
import { createBot } from './bot/index.js';
import { createAgent } from './agent/index.js';
import { createUIServer } from './ui/server.js';

async function main() {
  const argv = await yargs(hideBin(process.argv))
    .option('profile', {
      alias: 'p',
      type: 'string',
      description: 'Bot profile to use',
      default: 'default',
    })
    .option('host', {
      alias: 'h',
      type: 'string',
      description: 'Minecraft server host',
    })
    .option('port', {
      type: 'number',
      description: 'Minecraft server port',
    })
    .option('username', {
      alias: 'u',
      type: 'string',
      description: 'Bot username',
    })
    .option('provider', {
      type: 'string',
      description: 'LLM provider (openai, anthropic, ollama)',
    })
    .option('debug', {
      alias: 'd',
      type: 'boolean',
      description: 'Enable debug mode',
      default: false,
    })
    .option('no-autonomous', {
      type: 'boolean',
      description: 'Disable autonomous mode (only respond to chat)',
      default: false,
    })
    .option('ui-port', {
      type: 'number',
      description: 'Port for web UI dashboard',
      default: 3000,
    })
    .option('no-ui', {
      type: 'boolean',
      description: 'Disable web UI',
      default: false,
    })
    .help()
    .parse();

  // Load configuration
  const config = loadConfig(argv.profile);

  // Override config with CLI args
  if (argv.host) config.minecraft.host = argv.host;
  if (argv.port) config.minecraft.port = argv.port;
  if (argv.username) config.minecraft.username = argv.username;
  if (argv.provider) config.llm.provider = argv.provider as 'openai' | 'anthropic' | 'ollama';
  if (argv.debug) config.agent.debug = true;
  if (argv['no-autonomous']) config.agent.autonomousMode = false;

  const uiEnabled = !argv['no-ui'];
  const uiPort = argv['ui-port'] as number;

  console.log('╔═══════════════════════════════════════════╗');
  console.log('║         MC-Player - AI Minecraft Bot      ║');
  console.log('╠═══════════════════════════════════════════╣');
  console.log(`║  Profile:    ${config.profile.name.padEnd(28)}║`);
  console.log(`║  LLM:        ${config.llm.provider.padEnd(28)}║`);
  console.log(`║  Server:     ${(config.minecraft.host + ':' + config.minecraft.port).padEnd(28)}║`);
  console.log(`║  Username:   ${config.minecraft.username.padEnd(28)}║`);
  console.log(`║  Autonomous: ${(config.agent.autonomousMode ? 'Yes' : 'No').padEnd(28)}║`);
  if (uiEnabled) {
    console.log(`║  Dashboard:  ${('http://localhost:' + uiPort).padEnd(28)}║`);
  }
  console.log('╚═══════════════════════════════════════════╝');

  // Create LLM provider
  let llm;
  try {
    llm = createLLMProvider(config);
    console.log(`[LLM] Using ${llm.name} provider`);
  } catch (error) {
    console.error('[LLM] Failed to initialize:', error instanceof Error ? error.message : error);
    process.exit(1);
  }

  // Create UI server if enabled
  const uiServer = argv['no-ui'] ? null : createUIServer();

  // Create and connect bot
  const botController = createBot(config, {
    onSpawn: () => {
      console.log('[Bot] Ready to play!');

      // Create and start agent
      const agent = createAgent(botController.bot, botController.movements, llm!, config);

      // Connect UI server to bot and skills
      if (uiServer) {
        uiServer.setBot(botController.bot);
        uiServer.setSkills(agent.getSkills());
        uiServer.log('Bot spawned in world', 'info');
      }

      // Handle chat messages
      botController.bot.on('chat', (username, message) => {
        if (username === botController.bot.username) return;
        agent.handleChat(username, message);
        if (uiServer) {
          uiServer.log(`[Chat] ${username}: ${message}`, 'info');
        }
      });

      // Start autonomous behavior if enabled
      if (config.agent.autonomousMode) {
        console.log('[Agent] Starting autonomous mode...');
        agent.start();
        if (uiServer) {
          uiServer.log('Autonomous mode started', 'action');
        }
      } else {
        console.log('[Agent] Waiting for chat commands...');
      }
    },

    onDeath: () => {
      console.log('[Bot] Respawning...');
    },

    onChat: (username, message) => {
      if (config.agent.debug) {
        console.log(`[Chat] ${username}: ${message}`);
      }
    },

    onError: (error) => {
      console.error('[Bot] Error:', error.message);
    },

    onKicked: (reason) => {
      console.log('[Bot] Kicked from server:', reason);
      process.exit(1);
    },
  });

  // Start UI server if enabled
  if (uiServer) {
    uiServer.start(argv['ui-port'] as number);
  }

  try {
    await botController.connect();
  } catch (error) {
    console.error('[Bot] Failed to connect:', error instanceof Error ? error.message : error);
    process.exit(1);
  }

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n[Bot] Shutting down...');
    if (uiServer) {
      uiServer.stop();
    }
    botController.disconnect();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\n[Bot] Shutting down...');
    if (uiServer) {
      uiServer.stop();
    }
    botController.disconnect();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
