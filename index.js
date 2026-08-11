import dotenv from "dotenv";
dotenv.config();

import {
  Client,
  Events,
  EmbedBuilder,
  PermissionFlags,
  resolvePermissionsToBitfield
} from "@fluxerjs/core";

import { readFileSync } from "node:fs";

import { createCanvas, loadImage } from "canvas";

let reactionRoleMessageId = null;

const client = new Client();

// CONFIG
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

// Ticket System
const TICKETS = new Map();

function isTicket(channelId) {
  return TICKETS.has(channelId);
}

function getTicket(channelId) {
  return TICKETS.get(channelId);
}

function isParentTicket(channelId) {
  const t = TICKETS.get(channelId);
  return t && t.parent === null;
}

function isSubTicket(channelId) {
  const t = TICKETS.get(channelId);
  return t && t.parent !== null;
}

client.on(Events.Ready, async () => {
  console.log("PixelMan is online!");
  const guild = client.guilds.cache.first();
  if (!guild) return;

  for (const channel of guild.channels.cache.values()) {
    if (channel.name.startsWith("ticket-")) {
      TICKETS.set(channel.id, {
        parent: null,
        children: [],
        owner: channel.name.split("-")[1],
        createdAt: Date.now()
      });
    }
  }
});

//---Reconnect To Fluxer---
client.on("disconnect", () => {
  console.log("Gateway disconnected — attempting reconnect...");
  client.login(process.env.FLUXER_BOT_TOKEN);
});

/* -----------------------------
   EMBED WELCOME MESSAGE
------------------------------ */
client.on(Events.GuildMemberAdd, async (member) => {
    try {
        const guild = member.guild;
        const welcomeChannel = client.channels.cache.find(
            ch => ch.guildId === guild.id && ch.name === "👋-welcome-👋"
        );
        if (!welcomeChannel) return;

        // Load background and avatar
        const bg = await loadImage("welcome.png");
        const avatarUrl = member.displayAvatarURL({ size: 1024 });
        const avatar = await loadImage(avatarUrl);

        // Create canvas
        const canvas = createCanvas(bg.width, bg.height);
        const ctx = canvas.getContext("2d");

        // Draw background
        ctx.drawImage(bg, 0, 0, bg.width, bg.height);

        // Draw circular avatar
        const avatarSize = 1350; // was 180
        const avatarX = bg.width / 2 - avatarSize / 2;
        const avatarY = 200;
        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, avatarX, avatarY, avatarSize, avatarSize);
        ctx.restore();

        // Add text
        ctx.font = "bold 280px Sans-serif"; // was 48px
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.fillText(
            `Welcome, ${member.user.username}!`,
            bg.width / 2,
            bg.height - 150 // moved up for better spacing
        );

        // Convert to buffer
        const buffer = canvas.toBuffer("image/png");

        // Send composite image
        await welcomeChannel.send({
            content: `||<@${member.user.id}>||`,
            files: [{ name: "welcome.png", data: buffer }]
        });

    } catch (err) {
        console.error("WELCOME CARD ERROR:", err);
    }
});

/* -----------------------------
   Commands + Honeypot (FluxerJS)
------------------------------ */
client.on(Events.MessageCreate, async (msg) => {
    // --- LEVEL SYSTEM ---
    const userId = msg.author.id;
    const now = Date.now();
    const user = msg.author;
    const guild = msg.guild;
    const parentId = msg.channel.id;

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

    if (msg.content.startsWith("!ticket")) {
        const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
        const user = msg.author;

        // detect existing ticket
        const existing = client.channels.cache.find(
            ch => ch.guildId === guild.id && ch.name === `ticket-${user.id}`
        );

        if (existing) {
            if (!TICKETS.has(existing.id)) {
                TICKETS.set(existing.id, {
                    parent: null,
                    children: [],
                    owner: user.id,
                    createdAt: Date.now()
                });
            }

            await msg.reply(`You already have a ticket open: <#${existing.id}>`);
            return;
        }

        // CREATE NEW TICKET
        const parentId = msg.channel.parentId;

        const channel = await guild.createChannel({
            name: `ticket-${user.id}`,
            type: 0,
            parent_id: parentId
        });

        // ⭐ PERMISSION COPY MUST BE HERE ⭐
        try {
            const parentChannel = client.channels.cache.get(parentId);

            if (parentChannel) {
                // If you want custom perms, apply them here
                // FluxerJS cannot copy overwrites automatically
            }
        } catch (err) {
            console.error("PERMISSION COPY ERROR:", err);
        }

        // REGISTER TICKET
        TICKETS.set(channel.id, {
            parent: null,
            children: [],
            owner: user.id,
            createdAt: Date.now()
        });

        await msg.reply(`Your ticket has been created: <#${channel.id}>`);
    }

    // --- CLOSE TICKET ---
    if (msg.content === "!close") {
        try {
            const channelId = msg.channel.id;

            // Check registry
            if (!isTicket(channelId)) {
                await msg.reply("⚠️ This is not a ticket.");
                return;
            }

            const ticket = getTicket(channelId);

            // Close subtickets first
            if (ticket.children && ticket.children.length > 0) {
                for (const childId of ticket.children) {
                    try {
                        const childChannel = client.channels.cache.get(childId);
                        if (childChannel) {
                            await childChannel.delete({ silent: true });
                        }
                        TICKETS.delete(childId);
                    } catch (err) {
                        console.error("SUBTICKET CLOSE ERROR:", err);
                    }
                }
            }

            // Delete parent ticket from registry
            TICKETS.delete(channelId);

            // Delete the ticket channel
            try {
                await msg.reply("🗑️ Closing ticket...");
                await msg.channel.delete({ silent: true });
            } catch (err) {
                console.error("DELETE ERROR:", err);
                await msg.reply("⚠️ Could not delete the ticket channel.");
            }

        } catch (err) {
            console.error("CLOSE ERROR:", err);
            await msg.reply("⚠️ Close command crashed — check console.");
        }
    }

    // --- CREATE SUBTICKET ---
    if (msg.content.startsWith("!subticket")) {
        try {
            const parentId = msg.channel.id;

            // Check if current channel is a ticket
            if (!isTicket(parentId)) {
                await msg.reply("⚠️ This is not a ticket.");
                return;
            }

            const parentTicket = getTicket(parentId);
            const guild = msg.guild ?? await msg.client.guilds.resolve(msg.guildId);
            const user = msg.author;

            // Create subticket channel
            let subChannel;
            try {
                subChannel = await guild.createChannel({
                    type: 0,
                    name: `subticket-${user.id}-${Date.now()}`,
                    parent_id: msg.channel.parentId
                });
            } catch (err) {
                console.error("SUBTICKET CREATE ERROR:", err);
                await msg.reply("⚠️ Failed to create subticket channel.");
                return;
            }

            // Register subticket
            try {
                TICKETS.set(subChannel.id, {
                    parent: parentId,
                    children: [],
                    owner: user.id,
                    createdAt: Date.now()
                });

                // Add child to parent
                parentTicket.children.push(subChannel.id);
            } catch (err) {
                console.error("SUBTICKET REGISTRY ERROR:", err);
                await msg.reply("⚠️ Failed to register subticket.");
                return;
            }

            try {
                await subChannel.editPermission(user.id, {
                    type: 1, // member
                    allow: 1024 | 2048 | 4096, // normal numbers, NOT BigInt
                    deny: 0
                });

                await subChannel.editPermission(guild.id, {
                    type: 0, // role
                    deny: 1024 | 2048 // normal numbers
                });
            } catch (err) {
                console.error("SUBTICKET PERMISSION ERROR:", err);
            }

            await msg.reply(`📄 Subticket created: <#${subChannel.id}>`);

        } catch (err) {
            console.error("SUBTICKET ERROR:", err);
            await msg.reply("⚠️ Subticket command crashed — check console.");
        }
    }

    // --- CLOSE SUB-TICKET ---
    if (msg.content === "!closesub") {
      const channelId = msg.channel.id;

      // Must be a ticket
      if (!isTicket(channelId)) {
        await msg.reply("⚠️ This is not a ticket.");
        return;
      }

      // Must be a sub-ticket
      if (!isSubTicket(channelId)) {
        await msg.reply("⚠️ You can only use `!closesub` inside a sub-ticket.");
        return;
      }

      const ticket = getTicket(channelId);
      const parentId = ticket.parent;

      // Remove this sub-ticket from parent's children list
      const parentTicket = getTicket(parentId);
      parentTicket.children = parentTicket.children.filter(id => id !== channelId);

      // Remove from registry
      TICKETS.delete(channelId);

      await msg.reply("📄 Closing sub-ticket...");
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

}); 

// --- HONEYPOT BELOW THIS ---
client.on(Events.MessageCreate, async (msg) => {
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

await client.login(process.env.FLUXER_BOT_TOKEN);
