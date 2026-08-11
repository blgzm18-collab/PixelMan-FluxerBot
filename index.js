import dotenv from "dotenv";
dotenv.config();

import { Client, Events, EmbedBuilder } from "@fluxerjs/core";

let reactionRoleMessageId = null;

const client = new Client();

// CONFIG
const WELCOME_CHANNEL = "👋-welcome-👋";     // channel for join messages
const HONEYPOT_CHANNEL = "honeypot";   // trap channel
const LOG_CHANNEL = "📃-moderation-logs-📃";        // optional logging channel
// LEVEL SYSTEM STORAGE
const xpData = {}; // { userId: { xp: number, level: number, lastMessage: number } }
const ROLE_EMOJI_MAP = {
  "⭐": "1536583942663045126", // Gamer
  "🛠️": "1536583942663045121", // Dev Updates
  "🎉": "1536583942663045123", // Event Ping
  "📢": "1536583942663045122"  // Announcement Ping
};

client.on(Events.Ready, () => {
  console.log("PixelMan is online!");
});

/* -----------------------------
   EMBED WELCOME MESSAGE
------------------------------ */
client.on(Events.GuildMemberAdd, async (member) => {
  const channel = member.guild.channels.cache.find(
    ch => ch.name === WELCOME_CHANNEL
  );
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setTitle("👋 Welcome to the server!")
    .setDescription(
      `Hey <@${member.id}> — welcome to **${member.guild.name}**!\n\n` +
      `We're glad to have you here. Make sure to check out the rules and enjoy your stay!`
    )
    .setColor(0x5865f2)
    .setThumbnail(member.user.avatarURL)
    .setFooter({ text: `Member #${member.guild.memberCount}` })
    .setTimestamp();

  await channel.send({ embeds: [embed] });
});

/* -----------------------------
   Commands + Honeypot (FluxerJS)
------------------------------ */
client.on(Events.MessageCreate, async (msg) => {
    // --- LEVEL SYSTEM ---
    const userId = msg.author.id;
    const now = Date.now();

    // Ignore bots + commands
    if (!msg.author.bot && !msg.content.startsWith("!")) {

      // Initialize user data
      if (!xpData[userId]) {
        xpData[userId] = { xp: 0, level: 1, lastMessage: 0 };
      }

      const user = xpData[userId];

      // Anti-spam: XP every 10 seconds
      if (now - user.lastMessage >= 10000) {
        user.lastMessage = now;

        const xpGain = 15;
        user.xp += xpGain;

        // Level requirement: 100 XP per level
        const needed = user.level * 100;

        if (user.xp >= needed) {
          user.level++;
          user.xp -= needed;

          await msg.channel.send(
            `🎉 <@${userId}> leveled up to **Level ${user.level}**!`
          );
        }
      }
    }

    // --- SETUP TICKET PANEL ---
    if (msg.content === "!setup") {
      const embed = new EmbedBuilder()
        .setTitle("🎫 Ticket Support")
        .setDescription("Need help?\nUse `!ticket` to open a support ticket.")
        .setColor(0x5865f2)
        .setFooter({ text: "PixelMan Support System" })
        .setTimestamp();

      await msg.channel.send({ embeds: [embed] });
      await msg.reply("✅ Ticket panel created.");
    }

    // --- OPEN TICKET ---
    if (msg.content === "!ticket") {
      const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
      const user = msg.author;

      // Fetch all channels (FluxerJS way)
      const channels = await guild.fetchChannels().catch(() => null);
      if (!channels) {
        await msg.reply("⚠️ I couldn't fetch the server channels.");
        return;
      }

      // Check if user already has a ticket
      const existing = [...channels.values()].find(ch =>
        ch.name === `ticket-${user.id}`
      );

      if (existing) {
        await msg.reply("⚠️ You already have an open ticket.");
        return;
      }

      // Create ticket channel
      const channel = await guild.createChannel({
        name: `ticket-${user.id}`,
        type: 0, // text channel
      });

      // Set permissions (FluxerJS way)
      await channel.editPermission(guild.id, {
        type: 0, // role
        deny: ["ViewChannel"]
      });

      await channel.editPermission(user.id, {
        type: 1, // member
        allow: ["ViewChannel", "SendMessages"]
      });

      await channel.send(
        `🎫 **Ticket opened by <@${user.id}>**\nUse \`!close\` to close this ticket.`
      );

      await msg.reply("📨 Your ticket has been created!");
    }

    // --- CLOSE TICKET ---
    if (msg.content === "!close") {
      if (!msg.channel.name.startsWith("ticket-")) {
        await msg.reply("⚠️ This command can only be used inside a ticket.");
        return;
      }

      await msg.reply("🗑️ Closing ticket...");
      await msg.channel.delete({ silent: true }).catch(() => {});
    }

    // --- VERIFY COMMAND ---
    if (msg.content === "!verify") {
      const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
      if (!guild) return;

      // Fetch all roles (FluxerJS way)
      const roles = await guild.fetchRoles().catch(() => null);
      if (!roles) {
        await msg.reply("⚠️ I couldn't fetch the server roles.");
        return;
      }

      // Find the Verified role
      const role = roles.find(r => r.name === "Verified");
      if (!role) {
        await msg.reply("⚠️ The **Verified** role does not exist.");
        return;
      }

      // Fetch member (FluxerJS way)
      const member =
        guild.members.get(msg.author.id) ??
        (await guild.fetchMember(msg.author.id).catch(() => null));

      if (!member) {
        await msg.reply("⚠️ I couldn't fetch your member data.");
        return;
      }

      // Already verified?
      if (member.roles.cache.has(role.id)) {
        await msg.reply("✅ You are already verified.");
        return;
      }

      // Try to give the role
      try {
        await member.roles.add(role.id);
        await msg.reply("🎉 You have been verified!");
      } catch (err) {
        console.error("VERIFY ERROR:", err);
        await msg.reply("⚠️ I couldn't give you the Verified role.");
      }
    }

    // Reaction Roles
    if (msg.content === "!rrsetup") {
      const embed = new EmbedBuilder()
        .setTitle("🎭 Reaction Roles")
        .setDescription(
          "React to get roles:\n\n" +
          "⭐ — Gamer\n" +
          "🛠️ — Dev Updates\n" +
          "🎉 — Event Ping\n" +
          "📢 — Announcement Ping"
        )
        .setColor(0x5865f2);

      const panel = await msg.channel.send({ embeds: [embed] });

      await panel.react("⭐");
      await panel.react("🛠️");
      await panel.react("🎉");
      await panel.react("📢");

      reactionRoleMessageId = panel.id;

      await msg.reply("✅ Reaction role panel created.");
    }

    // --- PING COMMAND ---
    if (msg.content === "!ping") {
      await msg.reply("🏓 Pong!");
    }

    // --- KICK COMMAND ---
    if (msg.content.startsWith("!kick")) {
      const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
      if (!guild) return;

      const [cmd, target, ...rest] = msg.content.trim().split(/\s+/);
      const reason = rest.join(" ") || "No reason provided";

      // Parse mention -> userId (FluxerJS official)
      const userId = parseUserMention(target);

      if (!userId) {
        await msg.reply("⚠️ Please mention a user to kick. Example: `!kick @user reason`");
        return;
      }

      // Prevent kicking yourself
      if (userId === msg.author.id) {
        await msg.reply("⚠️ You cannot kick yourself.");
        return;
      }

      // Fetch moderator permissions
      const mod =
        guild.members.get(msg.author.id) ??
        (await guild.fetchMember(msg.author.id).catch(() => null));

      if (!mod) {
        await msg.reply("⚠️ Could not fetch your member data.");
        return;
      }

      const perms = mod.permissions;
      const canKick =
        perms.has(PermissionFlags.KickMembers) ||
        perms.has(PermissionFlags.Administrator);

      if (!canKick) {
        await msg.reply("⚠️ You don't have permission to kick members.");
        return;
      }

      // Check if target exists in guild
      const targetMember = await guild.fetchMember(userId).catch(() => null);
      if (!targetMember) {
        await msg.reply("⚠️ That user is not in the server.");
        return;
      }

      // Try to kick (FluxerJS official)
      try {
        await guild.kick(userId, { reason });

        await msg.reply(`👢 Kicked <@${userId}>. Reason: ${reason}`);

        const logChannel = guild.channels.cache.find(ch => ch.name === LOG_CHANNEL);
        if (logChannel) {
          await logChannel.send(
            `📝 **Kick Log:** <@${userId}> was kicked by <@${msg.author.id}>. Reason: ${reason}`
          );
        }

      } catch (err) {
        console.error("KICK ERROR:", err);
        await msg.reply("⚠️ I couldn't kick that user. Check my permissions or role hierarchy.");
      }
    }

  // --- HONEYPOT BELOW THIS ---
  if (msg.channel.name === HONEYPOT_CHANNEL) {
    // Prevent banning the owner
    const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
    if (!guild) return;
    if (msg.author.id === guild.ownerId) {
      console.log("Owner triggered honeypot — ignoring.");
      return;
    }

    try {
      await guild.ban(msg.author.id, {
        reason: "Triggered honeypot channel",
        deleteMessageDays: 1
      });

      const logChannel = guild.channels.cache.find(ch => ch.name === LOG_CHANNEL);
      if (logChannel) {
        await logChannel.send(
          `🚨 Honeypot triggered by **${msg.author.tag}** (${msg.author.id})`
        );
      }
    } catch (err) {
      console.error("HONEYPOT ERROR:", err);
      const logChannel = guild.channels.cache.find(ch => ch.name === LOG_CHANNEL);
      if (logChannel) {
        await logChannel.send(
          `⚠️ Honeypot failed to ban **${msg.author.tag}** (${msg.author.id})\nReason: ${err.rawBody?.message || err.message}`
        );
      }
    }
  }
});

client.on(Events.MessageReactionAdd, async ({ reaction, emoji, userId, messageId }) => {
  // Fetch the full message object (FluxerJS requirement)
  const msg = await reaction.fetchMessage().catch(() => null);
  if (!msg) return;

  // Only trigger inside honeypot channel
  if (msg.channel.name !== HONEYPOT_CHANNEL) return;

  const guild = msg.guild;
  if (!guild) return;

  // Fetch member
  const member = await guild.fetchMember(userId).catch(() => null);
  if (!member) return;

  // Ignore bots
  if (member.user.bot) return;

  // Prevent banning the owner
  if (userId === guild.ownerId) {
    console.log("Owner triggered honeypot — ignoring.");
    return;
  }

  try {
    await guild.ban(userId, {
      reason: "Triggered honeypot channel (reaction)",
      deleteMessageDays: 1
    });

    const logChannel = guild.channels.find(ch => ch.name === LOG_CHANNEL);
    if (logChannel) {
      await logChannel.send(
        `🚨 Honeypot reaction triggered by <@${userId}>`
      );
    }

  } catch (err) {
    console.error("HONEYPOT REACTION ERROR:", err);

    const logChannel = guild.channels.find(ch => ch.name === LOG_CHANNEL);
    if (logChannel) {
      await logChannel.send(
        `⚠️ Honeypot failed to ban <@${userId}>\nReason: ${err.rawBody?.message || err.message}`
      );
    }
  }
});

// Interaction

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton()) return;

  if (interaction.custom_id === "open_ticket") {
    const guild = interaction.guild;
    const user = interaction.user;

    // Create ticket channel
    const channel = await guild.channels.create({
      name: `ticket-${user.username}`,
      type: 0, // text channel
      permissionOverwrites: [
        {
          id: guild.id,
          deny: ["ViewChannel"]
        },
        {
          id: user.id,
          allow: ["ViewChannel", "SendMessages"]
        }
      ]
    });

    await channel.send(`🎫 **Ticket opened by <@${user.id}>**\nUse \`!close\` to close this ticket.`);
    await interaction.reply({ content: "📨 Your ticket has been created!", ephemeral: true });
  }
});

client.on(Events.MessageReactionAdd, async ({ reaction, emoji, userId, messageId }) => {
  if (messageId !== reactionRoleMessageId) return;

  // Fetch full message (Fluxer requirement)
  const msg = await reaction.fetchMessage().catch(() => null);
  if (!msg) return;

  const guild = msg.guild;
  if (!guild) return;

  const member = await guild.fetchMember(userId).catch(() => null);
  if (!member || member.user.bot) return;

  const roleId = ROLE_EMOJI_MAP[emoji.name];
  if (!roleId) return;

  await member.roles.add(roleId);
});

client.on(Events.MessageReactionRemove, async ({ reaction, emoji, userId, messageId }) => {
  if (messageId !== reactionRoleMessageId) return;

  const msg = await reaction.fetchMessage().catch(() => null);
  if (!msg) return;

  const guild = msg.guild;
  if (!guild) return;

  const member = await guild.fetchMember(userId).catch(() => null);
  if (!member || member.user.bot) return;

  const roleId = ROLE_EMOJI_MAP[emoji.name];
  if (!roleId) return;

  await member.roles.remove(roleId);
});

/* -----------------------------
   LOGIN
------------------------------ */
await client.login(process.env.FLUXER_BOT_TOKEN);
