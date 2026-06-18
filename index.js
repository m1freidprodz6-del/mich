const { Events, ActivityType, Client } = require('discord.js');
const mongoose = require('mongoose');
const loadComponents = require('./utils/ComponentLoader.js');
const loadEvents = require('./utils/EventLoader.js');
const registerCommands = require('./utils/RegisterCommands.js');
const checkIntents = require('./utils/CheckIntents.js');

const client = new Client({
	intents: ['Guilds', 'GuildMembers', 'GuildMessages', 'GuildPresences', 'DirectMessages', 'MessageContent', 'GuildVoiceStates'],
});

client.config = require('./config.json');
client.cooldowns = new Map();
client.cache = new Map();
client.messages = new Map();

bootstrap().catch((error) => {
	console.error(`Startup failed: ${error.stack || error}`);
	process.exit(1);
});

client.on(Events.ClientReady, async () => {
	console.log(`Logged in as ${client.user.tag}`);
	checkIntents(client);

	const getStatuses = async () => {
		const data = await fetch("https://api.erlc.gg/v2/server", {
			headers: { "server-key": client.config.ERLC_API },
		}).then(r => r.json()).catch(() => null);

		const players = data?.CurrentPlayers ?? 0;
		const members = client.guilds.cache.first()?.memberCount ?? 0;

		return [
			{ name: `Watching over ${players} players`, duration: 15_000 },
			{ name: `Watching over ${members} Members.`, duration: 15_000 },
			{ name: `dream is so sexy`, duration: 5_000 },
		];
	};

	const cycle = async () => {
		const statuses = await getStatuses();
		for (const entry of statuses) {
			client.user.setActivity(entry.name, { type: ActivityType.Custom });
			await new Promise(res => setTimeout(res, entry.duration));
		}
		cycle();
	};

	cycle();
});

client.on('messageCreate', async (message) => {
	if (message.author.bot) {
		return;
	}

	const prefix = client.config.prefix;
	if (!prefix || !message.content.startsWith(prefix)) {
		return;
	}

	const content = message.content.slice(prefix.length).trim();
	if (!content) {
		return;
	}

	const args = content.split(/\s+/);
	const commandName = args.shift()?.toLowerCase();
	if (!commandName) {
		return;
	}

	const command = client.messages.get(commandName);
	if (!command) {
		return;
	}

	try {
		await command.execute(message, args, client);
	} catch (error) {
		console.error(error);
		await message.reply(`There was an error running this command:\n\`\`\`${error.message || error}\`\`\``);
	}
});

async function bootstrap() {
	loadComponents(client);
	loadEvents(client);
	await registerCommands(client);
	await connectDatabase(client.config.mongoURL);
	await client.login(client.config.TOKEN);
}

async function connectDatabase(mongoURL) {
	if (!mongoURL) {
		console.warn('Skipping database connection');
		return;
	}

	await mongoose.connect(mongoURL);
	console.log('Connected to the database successfully');
}

async function handleInteraction(interaction, type) {
	const store = client[type];
	const componentKey = interaction.customId ?? interaction.commandName;
	const component = store?.get(componentKey);

	if (!component) {
		return;
	}

	try {
		await component.execute(interaction, client);
	} catch (error) {
		console.error(error);
		await replyToInteractionError(interaction, error);
	}
}

async function replyToInteractionError(interaction, error) {
	const payload = {
		content: `There was an error while executing this command:\n\`\`\`${error.message || error}\`\`\``,
		embeds: [],
		components: [],
		files: [],
	};

	if (interaction.deferred || interaction.replied) {
		await interaction.editReply(payload).catch(() => {});
		return;
	}

	await interaction.reply({ ...payload, ephemeral: true }).catch(async () => {
		await interaction.deferReply({ ephemeral: true }).catch(() => {});
		await interaction.editReply(payload).catch(() => {});
	});
}

client.on('interactionCreate', async (interaction) => {
	if (interaction.isCommand()) {
		return handleInteraction(interaction, 'commands');
	}

	if (interaction.isButton()) {
		return handleInteraction(interaction, 'buttons');
	}

	if (interaction.isStringSelectMenu()) {
		return handleInteraction(interaction, 'dropdowns');
	}

	if (interaction.isModalSubmit()) {
		return handleInteraction(interaction, 'modals');
	}
});