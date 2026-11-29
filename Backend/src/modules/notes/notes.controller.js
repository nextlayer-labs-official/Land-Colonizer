const prisma = require('../../lib/prisma');

// Deleted notes stay in the Recycle Bin for this long, then are removed for good
const BIN_DAYS = 30;
const binCutoff = () => new Date(Date.now() - BIN_DAYS * 24 * 60 * 60 * 1000);

// Whose notes to list. Everyone gets only their own; the Super Admin may pass ?user_id=<id> or ?user_id=all
// to read other users' notes (view only: editing and deleting stay limited to the owner).
function ownerFilter(req) {
  const asked = req.query.user_id;
  if (!req.user.is_system || asked === undefined || asked === '') return { user_id: req.user.id };
  if (asked === 'all') return {};
  const id = Number(asked);
  return Number.isInteger(id) && id > 0 ? { user_id: id } : { user_id: req.user.id };
}

async function getNotes(req, res) {
  const { search = '', bin } = req.query;
  const inBin = bin === '1' || bin === 'true';
  const owner = ownerFilter(req);

  // Clear out notes (of the users being listed) that have been in the bin longer than BIN_DAYS
  await prisma.note.deleteMany({ where: { ...owner, deleted_at: { lt: binCutoff() } } });

  const where = {
    ...owner,
    deleted_at: inBin ? { not: null } : null,
    ...(search.trim() ? {
      OR: [
        { title:   { contains: search } },
        { content: { contains: search } },
      ],
    } : {}),
  };
  const notes = await prisma.note.findMany({
    where,
    orderBy: inBin ? { deleted_at: 'desc' } : { updated_at: 'desc' },
    ...(req.user.is_system ? { include: { user: { select: { id: true, name: true } } } } : {}),
  });
  res.json(notes);
}

// Super Admin only: users who have notes, for the "Showing" filter on the Notes page
async function getNoteUsers(req, res) {
  if (!req.user.is_system) return res.status(403).json({ message: 'Only the Super Admin can view other users\' notes' });
  const counts = await prisma.note.groupBy({ by: ['user_id'], where: { deleted_at: null }, _count: { id: true } });
  const users = await prisma.user.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } });
  const byId = Object.fromEntries(counts.map(c => [c.user_id, c._count.id]));
  res.json(users.map(u => ({ ...u, notes: byId[u.id] || 0 })));
}

async function createNote(req, res) {
  const { title, content, color } = req.body;
  if (!title && !content) return res.status(400).json({ message: 'Note cannot be empty' });
  const note = await prisma.note.create({
    data: {
      title:   title   ? String(title).trim()   : null,
      content: content ? String(content).trim() : '',
      color:   color   || 'default',
      user_id: req.user.id,
    },
  });
  res.status(201).json(note);
}

async function updateNote(req, res) {
  const id = Number(req.params.id);
  const existing = await prisma.note.findFirst({ where: { id, user_id: req.user.id, deleted_at: null } });
  if (!existing) return res.status(404).json({ message: 'Note not found' });
  const { title, content, color } = req.body;
  const note = await prisma.note.update({
    where: { id },
    data: {
      title:   title   !== undefined ? (title   ? String(title).trim()   : null) : existing.title,
      content: content !== undefined ? (content ? String(content).trim() : '')   : existing.content,
      color:   color   !== undefined ? color                                      : existing.color,
    },
  });
  res.json(note);
}

// Moves the note to the Recycle Bin
async function deleteNote(req, res) {
  const id = Number(req.params.id);
  const existing = await prisma.note.findFirst({ where: { id, user_id: req.user.id, deleted_at: null } });
  if (!existing) return res.status(404).json({ message: 'Note not found' });
  const note = await prisma.note.update({ where: { id }, data: { deleted_at: new Date() } });
  res.json(note);
}

async function restoreNote(req, res) {
  const id = Number(req.params.id);
  const existing = await prisma.note.findFirst({ where: { id, user_id: req.user.id, deleted_at: { not: null } } });
  if (!existing) return res.status(404).json({ message: 'Note not found in Recycle Bin' });
  const note = await prisma.note.update({ where: { id }, data: { deleted_at: null } });
  res.json(note);
}

// Removes a note from the Recycle Bin for good
async function purgeNote(req, res) {
  const id = Number(req.params.id);
  const existing = await prisma.note.findFirst({ where: { id, user_id: req.user.id, deleted_at: { not: null } } });
  if (!existing) return res.status(404).json({ message: 'Note not found in Recycle Bin' });
  await prisma.note.delete({ where: { id } });
  res.json({ message: 'Deleted permanently' });
}

module.exports = { getNotes, getNoteUsers, createNote, updateNote, deleteNote, restoreNote, purgeNote, BIN_DAYS };
