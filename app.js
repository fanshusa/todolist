// 获取本地时区的“YYYY-MM-DD”格式的今天日期
function getTodayDateString() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

// 计算 localStorage 已使用的字节数（按UTF-8近似）
function getLocalStorageUsedBytes() {
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const value = localStorage.getItem(key) || '';
        bytes += new Blob([key]).size + new Blob([value]).size;
    }
    return bytes;
}

function formatBytes(bytes) {
    const kb = 1024;
    const mb = kb * 1024;
    if (bytes >= mb) return `${(bytes / mb).toFixed(2)} MB`;
    return `${Math.ceil(bytes / kb)} KB`;
}

// 主题设置
function getPreferredTheme() {
    const v = localStorage.getItem('theme');
    return v === 'dark' || v === 'eye' ? v : 'light';
}
function applyTheme(theme) {
    const b = document.body;
    b.classList.remove('theme-light','theme-dark','theme-eye');
    b.classList.add(theme === 'dark' ? 'theme-dark' : theme === 'eye' ? 'theme-eye' : 'theme-light');
}

const TOTAL_CAPACITY_IDB = 50 * 1024 * 1024;
async function updateStorageUsage() {
    const used = window.taskManager ? await window.taskManager.storage.getUsedBytes() : 0;
    const total = TOTAL_CAPACITY_IDB;
    const percent = Math.min(100, Math.round((used / total) * 100));
    const textEl = document.getElementById('storageUsageText');
    const barEl = document.getElementById('storageUsageBar');
    const pctEl = document.getElementById('storageUsagePercent');
    const labelEl = document.getElementById('storageBackendLabel');
    const hintEl = document.getElementById('storageCapacityHint');
    if (textEl) textEl.textContent = `${formatBytes(used)} / ~${formatBytes(total)}`;
    if (barEl) barEl.style.width = `${percent}%`;
    if (pctEl) pctEl.textContent = `${percent}%`;
    if (labelEl) labelEl.textContent = 'IndexedDB';
    if (hintEl) hintEl.textContent = '容量为估算值（IndexedDB 通常较大，如 ~50 MB）';
}

function createStorage() {
        const openDb = () => new Promise((resolve, reject) => {
            const req = indexedDB.open('todolist', 3);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
                if (!db.objectStoreNames.contains('tasks')) db.createObjectStore('tasks', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('files')) {
                    const fs = db.createObjectStore('files', { keyPath: 'id' });
                    fs.createIndex('byTask', 'taskId');
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const migrateFromKvIfNeeded = async (db) => {
            return await new Promise((resolve) => {
                const tx = db.transaction(['kv', 'tasks'], 'readwrite');
                let tasks = [];
                if (db.objectStoreNames.contains('kv')) {
                    const kvStore = tx.objectStore('kv');
                    const getReq = kvStore.get('tasks');
                    getReq.onsuccess = () => {
                        try {
                            tasks = getReq.result ? JSON.parse(getReq.result) : [];
                        } catch { tasks = []; }
                        if (tasks.length) {
                            const tStore = tx.objectStore('tasks');
                            tasks.forEach(t => tStore.put(t));
                        }
                    };
                }
                tx.oncomplete = () => resolve(tasks);
                tx.onerror = () => resolve([]);
            });
        };
        const idbGetAllTasks = async () => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('tasks', 'readonly');
                const store = tx.objectStore('tasks');
                const req = store.getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
        };
        const idbSaveAllTasks = async (tasks) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('tasks', 'readwrite');
                const store = tx.objectStore('tasks');
                const clearReq = store.clear();
                clearReq.onsuccess = () => {
                    try {
                        tasks.forEach(t => store.put(t));
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    } catch (e) {
                        reject(e);
                    }
                };
                clearReq.onerror = () => reject(clearReq.error);
            });
        };
        const idbUpsertTask = async (task) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('tasks', 'readwrite');
                const store = tx.objectStore('tasks');
                const req = store.put(task);
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            });
        };
        const idbDeleteTask = async (id) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('tasks', 'readwrite');
                const store = tx.objectStore('tasks');
                const req = store.delete(id);
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            });
        };
        const idbListFiles = async (taskId) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('files', 'readonly');
                const store = tx.objectStore('files');
                const idx = store.index('byTask');
                const req = idx.getAll(taskId);
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
        };
        const idbAddFiles = async (taskId, files) => {
            if (!files || !files.length) return [];
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('files', 'readwrite');
                const store = tx.objectStore('files');
                try {
                    const created = [];
                    files.forEach((file) => {
                        const id = Date.now() + Math.random();
                        store.put({ id, taskId, name: file.name, type: file.type, size: file.size, blob: file });
                        created.push({ id, taskId, name: file.name, type: file.type, size: file.size });
                    });
                    tx.oncomplete = () => resolve(created);
                    tx.onerror = () => reject(tx.error);
                } catch (e) { reject(e); }
            });
        };
        const idbDeleteFile = async (id) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('files', 'readwrite');
                const store = tx.objectStore('files');
                const req = store.delete(id);
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            });
        };
        const idbGetFile = async (id) => {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('files', 'readonly');
                const store = tx.objectStore('files');
                const req = store.get(id);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
        };
        const idbGetUsedBytes = async () => {
            const tasks = await idbGetAllTasks();
            let bytes = 0;
            for (const t of tasks) {
                bytes += new Blob([String(t.id)]).size + new Blob([JSON.stringify(t)]).size;
            }
            const db = await openDb();
            const filesBytes = await new Promise((resolve) => {
                const tx = db.transaction('files', 'readonly');
                const store = tx.objectStore('files');
                const req = store.getAll();
                req.onsuccess = () => {
                    const arr = req.result || [];
                    resolve(arr.reduce((sum, f) => sum + (f.size || (f.blob ? f.blob.size : 0) || 0), 0));
                };
                req.onerror = () => resolve(0);
            });
            return bytes + filesBytes;
        };
        return {
            async loadAll() {
                let tasks = await idbGetAllTasks();
                if (!tasks.length) {
                    const db = await openDb();
                    const migrated = await migrateFromKvIfNeeded(db);
                    if (migrated.length) tasks = migrated;
                }
                return tasks;
            },
            async saveAll(tasks) {
                await idbSaveAllTasks(tasks);
            },
            async upsertTask(task) { await idbUpsertTask(task); },
            async deleteTask(id) { await idbDeleteTask(id); },
            async getUsedBytes() { return await idbGetUsedBytes(); },
            async addFiles(taskId, files) { return await idbAddFiles(taskId, files); },
            async listFiles(taskId) { return await idbListFiles(taskId); },
            async deleteFile(fileId) { return await idbDeleteFile(fileId); },
            async getFile(fileId) { return await idbGetFile(fileId); }
        };
}
class TaskManager {
    constructor() {
        this.tasks = [];
        this.currentFilter = 'all';
        this.currentDateFilter = 'all';
        this.viewMode = 'list';
        this.calendarCursor = new Date();
        this.storage = createStorage();
        this.init();
    }
    async init() {
        this.bindEvents();
        try {
            const legacy = localStorage.getItem('tasks');
            if (legacy) {
                const arr = JSON.parse(legacy);
                if (Array.isArray(arr) && arr.length) {
                    for (const t of arr) {
                        await this.storage.upsertTask(t);
                    }
                }
                localStorage.removeItem('tasks');
            }
        } catch {}
        this.tasks = (await this.storage.loadAll()).map(t => ({
            id: t.id,
            title: t.title !== undefined ? t.title : (t.text || ''),
            content: t.content !== undefined ? t.content : '',
            completed: !!t.completed,
            dueDate: t.dueDate || null,
            createdAt: t.createdAt || new Date().toISOString()
        }));
        this.render();
        this.updateStats();
    }
    async addTask(title, content, dueDate, files = []) {
        if (!title.trim()) return;
        const task = {
            id: Date.now(),
            title: title.trim(),
            content: (content || '').trim(),
            completed: false,
            dueDate: dueDate || null,
            createdAt: new Date().toISOString()
        };
        this.tasks.unshift(task);
        await this.storage.upsertTask(task);
        if (files && files.length) {
            const cfiles = await this.compressFiles(files);
            await this.storage.addFiles(task.id, cfiles);
        }
        this.render();
        this.updateStats();
        this.showNotification('任务添加成功');
    }
    async toggleTask(id) {
        const task = this.tasks.find(t => t.id === id);
        if (task) {
            task.completed = !task.completed;
            await this.storage.upsertTask(task);
            this.render();
            this.updateStats();
            this.showNotification(task.completed ? '任务已完成' : '任务已恢复');
        }
    }
    async deleteTask(id) {
        this.tasks = this.tasks.filter(t => t.id !== id);
        await this.storage.deleteTask(id);
        this.render();
        this.updateStats();
        this.showNotification('任务已删除');
    }
    setFilter(filter) {
        this.currentFilter = filter;
        this.render();
        this.updateFilterButtons();
    }
    setDateFilter(filter) {
        this.currentDateFilter = filter;
        this.render();
        this.updateFilterButtons();
    }
    getFilteredTasks() {
        let base = this.tasks;
        if (this.currentFilter === 'active') base = base.filter(t => !t.completed);
        else if (this.currentFilter === 'completed') base = base.filter(t => t.completed);
        const mapStatus = (t) => {
            const s = this.getDateStatus(t.dueDate);
            if (s === null) return 'none';
            if (s === 'due-today') return 'today';
            if (s === 'due-soon') return 'soon';
            if (s === 'overdue') return 'overdue';
            return 'future';
        };
        const f = this.currentDateFilter;
        if (f !== 'all') base = base.filter(t => mapStatus(t) === f);
        return base;
    }
    updateStats() {
        const total = this.tasks.length;
        const active = this.tasks.filter(t => !t.completed).length;
        const completed = this.tasks.filter(t => t.completed).length;
        document.getElementById('totalTasks').textContent = total;
        document.getElementById('activeTasks').textContent = active;
        document.getElementById('completedTasks').textContent = completed;
        updateStorageUsage();
    }
    getDateStatus(dueDate) {
        if (!dueDate) return null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const due = new Date(dueDate);
        due.setHours(0, 0, 0, 0);
        const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
        if (diffDays < 0) return 'overdue';
        if (diffDays === 0) return 'due-today';
        if (diffDays <= 3) return 'due-soon';
        return 'normal';
    }
    formatDate(dateString) {
        if (!dateString) return '';
        const date = new Date(dateString);
        return date.toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    }
    render() {
        const listEl = document.getElementById('taskList');
        const emptyState = document.getElementById('emptyState');
        const calendarEl = document.getElementById('calendarView');
        if (this.viewMode === 'calendar') {
            listEl.style.display = 'none';
            emptyState.style.display = 'none';
            calendarEl.style.display = 'block';
            this.renderCalendar();
            return;
        }
        listEl.style.display = '';
        calendarEl.style.display = 'none';
        const filteredTasks = this.getFilteredTasks();
        if (filteredTasks.length === 0) {
            listEl.innerHTML = '';
            emptyState.style.display = 'block';
            return;
        }
        emptyState.style.display = 'none';
        listEl.innerHTML = filteredTasks.map(task => {
            const dateStatus = this.getDateStatus(task.dueDate);
            const statusClass = dateStatus ? dateStatus : '';
            const accent = task.completed ? 'border-l-4 border-green-500' : (
                dateStatus === 'overdue' ? 'border-l-4 border-red-500' :
                dateStatus === 'due-today' ? 'border-l-4 border-blue-500' :
                dateStatus === 'due-soon' ? 'border-l-4 border-cyan-500' : 'border-l-4 border-gray-200'
            );
            return `
                <div class="task-card bg-white shadow-lg p-6 fade-in ${statusClass} ${accent}" data-id="${task.id}">
                    <div class="flex items-start space-x-4">
                        <button 
                            class="flex-shrink-0 w-6 h-6 rounded-full border-2 border-gray-300 hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 transition-all ${task.completed ? 'bg-blue-600 border-blue-600' : 'bg-white'}"
                            onclick="taskManager.toggleTask(${task.id})"
                        >
                            ${task.completed ? '<i class="fa fa-check text-white text-xs"></i>' : ''}
                        </button>
                        
                        <div class="flex-1 min-w-0">
                            <div class="flex items-start justify-between">
                                <div class="flex-1">
                                    <h3 class="text-xl font-semibold text-gray-900 ${task.completed ? 'completed' : ''}">${this.escapeHtml(task.title)}</h3>
                                    ${task.content ? `<p class="mt-1 text-sm text-gray-700">${this.escapeHtml(task.content)}</p>` : ''}
                                    ${task.dueDate ? `
                                        <div class="mt-2">
                                            <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                                dateStatus === 'overdue' ? 'bg-red-100 text-red-800' :
                                                dateStatus === 'due-today' ? 'bg-blue-100 text-blue-800' :
                                                dateStatus === 'due-soon' ? 'bg-cyan-100 text-cyan-800' :
                                                'bg-gray-100 text-gray-800'
                                            }">
                                                <i class="fa fa-calendar mr-1"></i>
                                                ${this.formatDate(task.dueDate)}
                                                ${dateStatus === 'overdue' ? ' (已过期)' : dateStatus === 'due-today' ? ' (今天到期)' : dateStatus === 'due-soon' ? ' (即将到期)' : ''}
                                            </span>
                                        </div>
                                    ` : ''}
                                    <div class="mt-2 text-xs text-gray-500">
                                        <i class="fa fa-clock-o mr-1"></i>
                                        创建于 ${this.formatDate(task.createdAt)}
                                    </div>
                                    <div class="mt-3" id="attach-${task.id}"></div>
                                </div>
                                
                                <div class="flex items-center gap-2 ml-4">
                                    <button 
                                        class="text-blue-600 hover:text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 p-1 rounded transition-all"
                                        onclick="taskManager.openEditTaskModal(${task.id})"
                                        title="编辑任务"
                                    >
                                        <i class="fa fa-pencil"></i>
                                    </button>
                                    <button 
                                        class="text-red-500 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 p-1 rounded transition-all"
                                        onclick="taskManager.deleteTask(${task.id})"
                                        title="删除任务"
                                    >
                                        <i class="fa fa-trash"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
        this.renderAttachmentsForList(filteredTasks);
        if (window.replaceFaIcons) window.replaceFaIcons();
    }
    async updateTask(id, fields) {
        const t = this.tasks.find(x => x.id === id);
        if (!t) return;
        if (typeof fields.title === 'string') t.title = fields.title.trim();
        if (typeof fields.content === 'string') t.content = fields.content.trim();
        if (typeof fields.dueDate !== 'undefined') t.dueDate = fields.dueDate || null;
        await this.storage.upsertTask(t);
        this.render();
        this.updateStats();
        this.showNotification('任务已更新');
    }
    async compressFiles(files) {
        const out = [];
        for (const f of files || []) {
            if (f && typeof f.type === 'string' && f.type.startsWith('image/')) out.push(await this._compressImage(f));
            else out.push(f);
        }
        return out;
    }
    async _compressImage(file) {
        if ((file.type || '').toLowerCase() === 'image/png') return file;
        let imgObj;
        try { imgObj = await createImageBitmap(file); }
        catch (e) {
            imgObj = await new Promise((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = fr.result; };
                fr.onerror = reject; fr.readAsDataURL(file);
            });
        }
        const w = imgObj.width, h = imgObj.height;
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imgObj, 0, 0, w, h);
        const blob = await new Promise(res => canvas.toBlob(res, 'image/png', 1));
        if (!blob) return file;
        const base = (file.name || 'image').replace(/\.[^/.]+$/, '');
        const name = base + '.png';
        return new File([blob], name, { type: 'image/png' });
    }
    async renderAttachmentsForList(tasks) {
        for (const t of tasks) {
            const cont = document.getElementById(`attach-${t.id}`);
            if (!cont) continue;
            const files = await this.storage.listFiles(t.id);
            if (!files.length) { cont.innerHTML = ''; continue; }
            const items = files.map(f => {
                const isImg = f.type && f.type.startsWith('image/');
                const btns = `
                    <div class="mt-1 flex gap-2">
                        <button class="text-xs text-blue-600" onclick="taskManager.downloadAttachment(${f.id})">下载</button>
                        <button class="text-xs text-red-600" onclick="taskManager.deleteAttachment(${f.id}, ${t.id})">删除</button>
                    </div>
                `;
                return `
                    <div class="border rounded p-2">
                        ${isImg ? `<img data-file-id="${f.id}" class="h-16 w-16 object-cover rounded cursor-zoom-in" onclick="taskManager.previewAttachment(${f.id})">` : `<div class="text-xs text-gray-700">${this.escapeHtml(f.name)} (${Math.round((f.size||0)/1024)} KB)</div>`}
                        ${btns}
                    </div>
                `;
            }).join('');
            cont.innerHTML = `<div class="grid grid-cols-6 gap-2">${items}</div>`;
            const imgs = cont.querySelectorAll('img[data-file-id]');
            imgs.forEach(async img => {
                const fid = Number(img.getAttribute('data-file-id'));
                const file = await this.storage.getFile(fid);
                if (file && file.blob) img.src = URL.createObjectURL(file.blob);
            });
        }
    }
    async downloadAttachment(fileId) {
        const f = await this.storage.getFile(fileId);
        if (!f || !f.blob) return;
        const url = URL.createObjectURL(f.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = f.name || '附件';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async deleteAttachment(fileId, taskId) {
        await this.storage.deleteFile(fileId);
        const cont = document.getElementById(`attach-${taskId}`);
        if (cont) {
            const files = await this.storage.listFiles(taskId);
            if (!files.length) { cont.innerHTML = ''; return; }
            await this.renderAttachmentsForList([{ id: taskId }]);
        }
        this.showNotification('附件已删除');
        updateStorageUsage();
    }
    async previewAttachment(fileId) {
        const f = await this.storage.getFile(fileId);
        if (!f || !f.blob) return;
        const url = URL.createObjectURL(f.blob);
        this._previewUrl = url;
        const name = this.escapeHtml(f.name || '图片');
        const html = `
            <div class="text-lg font-semibold text-gray-900 mb-3">${name}</div>
            <div class="max-h-[70vh] overflow-auto">
                <img src="${url}" class="max-w-full rounded" />
            </div>
            <div class="mt-3 flex gap-2">
                <button class="px-3 py-1.5 rounded bg-blue-600 text-white" onclick="taskManager.downloadAttachment(${fileId})">下载</button>
                <a href="${url}" target="_blank" class="px-3 py-1.5 rounded bg-gray-200 text-gray-700 hover:bg-gray-300">新标签打开</a>
                <button class="px-3 py-1.5 rounded bg-gray-200 text-gray-700 hover:bg-gray-300" onclick="taskManager.hideModal()">关闭</button>
            </div>
        `;
        this.showModal(html);
    }
    renderCalendar() {
        const labelEl = document.getElementById('calendarMonthLabel');
        const gridEl = document.getElementById('calendarGrid');
        const year = this.calendarCursor.getFullYear();
        const month = this.calendarCursor.getMonth();
        labelEl.textContent = `${year}年${month + 1}月`;
        const firstDay = new Date(year, month, 1);
        const startWeekday = firstDay.getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const prevDays = startWeekday;
        const cells = [];
        for (let i = 0; i < prevDays; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
        while (cells.length % 7 !== 0) cells.push(null);
        const byDate = {};
        const tasks = this.getFilteredTasks();
        tasks.forEach(t => {
            if (!t.dueDate) return;
            const k = new Date(t.dueDate);
            const kStr = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2,'0')}-${String(k.getDate()).padStart(2,'0')}`;
            if (!byDate[kStr]) byDate[kStr] = [];
            byDate[kStr].push(t);
        });
        const todayStr = (() => { const td = new Date(); return `${td.getFullYear()}-${String(td.getMonth()+1).padStart(2,'0')}-${String(td.getDate()).padStart(2,'0')}`; })();
        gridEl.innerHTML = cells.map(c => {
            if (!c) return `<div class="border border-gray-200 rounded h-28 bg-gray-50"></div>`;
            const y = c.getFullYear();
            const m = String(c.getMonth()+1).padStart(2,'0');
            const d = String(c.getDate()).padStart(2,'0');
            const key = `${y}-${m}-${d}`;
            const list = byDate[key] || [];
            const isToday = key === todayStr;
            const headerCls = isToday ? 'text-blue-600 font-semibold' : 'text-gray-700';
            const items = list.slice(0,3).map(t => {
                const snippet = t.content ? ` — ${this.escapeHtml(t.content).slice(0,20)}` : '';
                const cls = t.completed ? 'line-through text-gray-400' : 'text-gray-800';
                return `<div class="calendar-task-item text-xs truncate ${cls}" data-id="${t.id}" data-date="${key}">• ${this.escapeHtml(t.title)}${snippet}</div>`;
            }).join('');
            const more = list.length > 3 ? `<div class="text-xs text-gray-500">+${list.length - 3}</div>` : '';
            return `
                <div class="calendar-cell border border-gray-200 rounded h-28 p-2 flex flex-col" data-date="${key}">
                    <div class="text-xs ${headerCls}">${c.getDate()}</div>
                    <div class="mt-1 space-y-0.5 overflow-hidden">${items}${more}</div>
                </div>
            `;
        }).join('');
        const grid = document.getElementById('calendarGrid');
        if (grid && !this._calendarBound) {
            this._calendarBound = true;
            grid.addEventListener('click', (e) => {
                const item = e.target.closest('.calendar-task-item');
                if (item) { const id = Number(item.getAttribute('data-id')); if (!isNaN(id)) this.openTaskDetailById(id); return; }
                const cell = e.target.closest('.calendar-cell');
                if (cell) { const dk = cell.getAttribute('data-date'); if (dk) this.openDayDetailByKey(dk); }
            });
        }
    }
    setViewMode(view) {
        this.viewMode = view;
        this.updateViewButtons();
        this.render();
    }
    updateViewButtons() {
        document.querySelectorAll('.view-btn').forEach(btn => {
            btn.className = `view-btn px-3 py-1.5 rounded-lg transition-all ${btn.dataset.view === this.viewMode ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`;
        });
    }
    prevMonth() {
        this.calendarCursor = new Date(this.calendarCursor.getFullYear(), this.calendarCursor.getMonth() - 1, 1);
        if (this.viewMode === 'calendar') this.renderCalendar();
    }
    nextMonth() {
        this.calendarCursor = new Date(this.calendarCursor.getFullYear(), this.calendarCursor.getMonth() + 1, 1);
        if (this.viewMode === 'calendar') this.renderCalendar();
    }
    toToday() {
        this.calendarCursor = new Date();
        if (this.viewMode === 'calendar') this.renderCalendar();
    }
    updateFilterButtons() {
        const statusBtns = document.querySelectorAll('.filter-btn');
        statusBtns.forEach(btn => {
            btn.className = `filter-btn px-4 py-2 rounded-lg transition-all ${btn.dataset.filter === this.currentFilter ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`;
        });
        const dateBtns = document.querySelectorAll('.date-filter-btn');
        dateBtns.forEach(btn => {
            btn.className = `date-filter-btn px-3 py-1.5 rounded-lg transition-all ${btn.dataset.dateFilter === this.currentDateFilter ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`;
        });
    }
    showModal(html) {
        const modal = document.getElementById('taskModal');
        const content = document.getElementById('taskModalContent');
        if (!modal || !content) return;
        content.innerHTML = html;
        modal.classList.remove('hidden');
    }
    hideModal() {
        const modal = document.getElementById('taskModal');
        if (!modal) return;
        modal.classList.add('hidden');
        if (this._pasteTarget && this._onModalPaste) {
            try { this._pasteTarget.removeEventListener('paste', this._onModalPaste, true); } catch {}
        }
        this._pasteTarget = null;
        this._onModalPaste = null;
        if (this._previewUrl) { try { URL.revokeObjectURL(this._previewUrl); } catch {} this._previewUrl = null; }
    }
    openTaskDetailById(id) {
        const t = this.tasks.find(x => x.id === id);
        if (!t) return;
        const dateStatus = this.getDateStatus(t.dueDate);
        const statusText = t.completed ? '已完成' : '进行中';
        const dueText = t.dueDate ? this.formatDate(t.dueDate) : '未设置';
        const html = `
            <div class="text-lg font-semibold text-gray-900 mb-2">${this.escapeHtml(t.title)}</div>
            ${t.content ? `<div class=\"text-sm text-gray-700 mb-2\">${this.escapeHtml(t.content)}</div>` : ''}
            <div class="text-sm text-gray-600 mb-1">状态：${statusText}</div>
            <div class="text-sm text-gray-600 mb-4">截止：${dueText}${dateStatus === 'overdue' ? '（已过期）' : dateStatus === 'due-today' ? '（今天到期）' : dateStatus === 'due-soon' ? '（即将到期）' : ''}</div>
            <div class="flex gap-2">
                <button class="px-3 py-1.5 rounded bg-blue-600 text-white" onclick="taskManager.openEditTaskModal(${t.id});">编辑</button>
                <button class="px-3 py-1.5 rounded bg-blue-600 text-white" onclick="taskManager.toggleTask(${t.id}); taskManager.hideModal();">切换完成</button>
                <button class="px-3 py-1.5 rounded bg-red-600 text-white" onclick="taskManager.deleteTask(${t.id}); taskManager.hideModal();">删除</button>
            </div>
        `;
        this.showModal(html);
    }
    openEditTaskModal(id) {
        const t = this.tasks.find(x => x.id === id);
        if (!t) return;
        const html = `
            <div class="text-lg font-semibold text-gray-900 mb-3">编辑任务</div>
            <form id="editTaskForm" class="space-y-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">任务标题</label>
                    <input type="text" id="editTitle" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent" value="${this.escapeHtml(t.title)}" required>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">任务内容</label>
                    <textarea id="editContent" rows="4" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent">${this.escapeHtml(t.content || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">截止日期</label>
                    <input type="date" id="editDueDate" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">已有附件</label>
                    <div id="editExistingPreview" class="grid grid-cols-6 gap-2"></div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">添加附件</label>
                    <div id="editAttachDrop" class="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center text-sm text-gray-600 cursor-pointer">点击或拖拽文件至此，或直接 Ctrl+V 粘贴截图</div>
                    <input type="file" id="editAttachInput" multiple class="hidden" accept="image/*,application/pdf,application/zip,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                    <div id="editAttachPreview" class="mt-2 grid grid-cols-6 gap-2"></div>
                </div>
                <div class="flex gap-2">
                    <button type="submit" class="flex-1 bg-blue-600 text-white py-2 px-4 rounded-lg hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2">保存</button>
                    <button type="button" id="editCancel" class="flex-1 bg-gray-200 text-gray-700 py-2 px-4 rounded-lg hover:bg-gray-300">取消</button>
                </div>
            </form>
        `;
        this.showModal(html);
        const dueInput = document.getElementById('editDueDate');
        if (dueInput) dueInput.value = t.dueDate ? t.dueDate : '';
        const existing = document.getElementById('editExistingPreview');
        this.storage.listFiles(t.id).then(files => {
            existing.innerHTML = files.map(f => {
                const isImg = f.type && f.type.startsWith('image/');
                return `
                    <div class="border rounded p-2">
                        ${isImg ? `<img data-file-id="${f.id}" class="h-16 w-16 object-cover rounded">` : `<div class="text-xs text-gray-700">${this.escapeHtml(f.name)} (${Math.round((f.size||0)/1024)} KB)</div>`}
                        <div class="mt-1 flex gap-2">
                            <button class="text-xs text-blue-600" onclick="taskManager.downloadAttachment(${f.id})">下载</button>
                            <button class="text-xs text-red-600" onclick="taskManager.deleteAttachment(${f.id}, ${t.id})">删除</button>
                        </div>
                    </div>
                `;
            }).join('');
            const imgs = existing.querySelectorAll('img[data-file-id]');
            imgs.forEach(async img => { const fid = Number(img.getAttribute('data-file-id')); const file = await this.storage.getFile(fid); if (file && file.blob) img.src = URL.createObjectURL(file.blob); img.classList.add('cursor-zoom-in'); img.onclick = () => taskManager.previewAttachment(fid); });
        });
        const attachInput = document.getElementById('editAttachInput');
        const drop = document.getElementById('editAttachDrop');
        const preview = document.getElementById('editAttachPreview');
        const pending = [];
        const renderPreview = () => {
            preview.innerHTML = pending.map((file, idx) => {
                const isImg = file.type.startsWith('image/');
                const url = isImg ? URL.createObjectURL(file) : '';
                return `
                    <div class="border rounded p-1 text-center" data-idx="${idx}">
                        ${isImg ? `<img src="${url}" class="w-full h-16 object-cover rounded">` : `<div class="text-xs truncate">${this.escapeHtml(file.name)}</div>`}
                        <button type="button" class="mt-1 text-xs text-red-600" onclick="taskManager._removePendingEditFile(${idx})">移除</button>
                    </div>
                `;
            }).join('');
        };
        this._removePendingEditFile = (i) => { if (i>=0 && i<pending.length) { pending.splice(i,1); renderPreview(); } };
        if (drop) {
            drop.addEventListener('click', () => attachInput.click());
            drop.addEventListener('dragover', (e) => { e.preventDefault(); });
            drop.addEventListener('drop', (e) => { e.preventDefault(); const files = Array.from(e.dataTransfer.files || []); files.forEach(f => pending.push(f)); renderPreview(); });
        }
        const nameForShot = () => { const d = new Date(); const pad = (n) => String(n).padStart(2,'0'); return `Screenshot_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`; };
        const handlePaste = (e) => {
            const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
            let added = false;
            items.forEach(it => { const blob = it.getAsFile && it.getAsFile(); if (blob && (blob.type?.startsWith('image/'))) { const file = (blob.name && blob.name.trim()) ? blob : new File([blob], nameForShot(), { type: blob.type || 'image/png' }); pending.push(file); added = true; } });
            if (added) { e.preventDefault(); renderPreview(); }
        };
        const modalRoot = document.getElementById('taskModal');
        this._onModalPaste = (e) => { handlePaste(e); e.stopPropagation(); };
        this._pasteTarget = modalRoot;
        if (modalRoot) modalRoot.addEventListener('paste', this._onModalPaste, { capture: true });
        if (attachInput) attachInput.addEventListener('change', () => { const files = Array.from(attachInput.files || []); files.forEach(f => pending.push(f)); renderPreview(); });
        const form = document.getElementById('editTaskForm');
        const cancelBtn = document.getElementById('editCancel');
        if (cancelBtn) cancelBtn.addEventListener('click', () => this.hideModal());
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = (document.getElementById('editTitle').value || '').trim();
            const content = document.getElementById('editContent').value || '';
            const due = document.getElementById('editDueDate').value || '';
            await this.updateTask(id, { title, content, dueDate: due });
            if (pending.length) {
                const cfiles = await this.compressFiles(pending);
                await this.storage.addFiles(id, cfiles);
            }
            this.hideModal();
            updateStorageUsage();
        });
    }
    openAddTaskModal() {
        const html = `
            <div class="text-lg font-semibold text-gray-900 mb-3">添加任务</div>
            <form id="addTaskForm" class="space-y-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">任务标题</label>
                    <input type="text" id="addTitle" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent" placeholder="请输入任务标题" required>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">任务内容（可选）</label>
                    <textarea id="addContent" rows="3" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent" placeholder="请输入任务详细内容"></textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">附件（可选）</label>
                    <div id="addAttachDrop" class="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center text-sm text-gray-600 cursor-pointer">点击或拖拽文件至此，或直接 Ctrl+V 粘贴截图</div>
                    <input type="file" id="addAttachInput" multiple class="hidden" accept="image/*,application/pdf,application/zip,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
                    <div id="addAttachPreview" class="mt-2 grid grid-cols-6 gap-2"></div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">截止日期（可选）</label>
                    <input type="date" id="addDueDate" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent">
                </div>
                <button type="submit" class="w-full bg-blue-600 text-white py-2 px-4 rounded-lg hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2">添加</button>
            </form>
        `;
        this.showModal(html);
        const f = document.getElementById('addTaskForm');
        const dd = document.getElementById('addDueDate');
        if (dd) dd.value = getTodayDateString();
        const attachInput = document.getElementById('addAttachInput');
        const drop = document.getElementById('addAttachDrop');
        const preview = document.getElementById('addAttachPreview');
        const pending = [];
        const renderPreview = () => {
            preview.innerHTML = pending.map((file, idx) => {
                const isImg = file.type.startsWith('image/');
                const url = isImg ? URL.createObjectURL(file) : '';
                return `
                    <div class="border rounded p-1 text-center" data-idx="${idx}">
                        ${isImg ? `<img src="${url}" class="w-full h-16 object-cover rounded">` : `<div class="text-xs truncate">${this.escapeHtml(file.name)}</div>`}
                        <button type="button" class="mt-1 text-xs text-red-600" onclick="taskManager._removePendingFile(${idx})">移除</button>
                    </div>
                `;
            }).join('');
        };
        this._removePendingFile = (i) => { if (i>=0 && i<pending.length) { pending.splice(i,1); renderPreview(); } };
        if (drop) {
            drop.addEventListener('click', () => attachInput.click());
            drop.addEventListener('dragover', (e) => { e.preventDefault(); });
            drop.addEventListener('drop', (e) => {
                e.preventDefault();
                const files = Array.from(e.dataTransfer.files || []);
                files.forEach(f => pending.push(f));
                renderPreview();
            });
        }
        const nameForShot = () => {
            const d = new Date();
            const pad = (n) => String(n).padStart(2,'0');
            return `Screenshot_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
        };
        const handlePaste = (e) => {
            const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
            let added = false;
            items.forEach(it => {
                const blob = it.getAsFile && it.getAsFile();
                if (blob && (blob.type?.startsWith('image/'))) {
                    const file = (blob.name && blob.name.trim()) ? blob : new File([blob], nameForShot(), { type: blob.type || 'image/png' });
                    pending.push(file);
                    added = true;
                }
            });
            if (added) { e.preventDefault(); renderPreview(); }
        };
        const modalRoot = document.getElementById('taskModal');
        this._onModalPaste = (e) => { handlePaste(e); e.stopPropagation(); };
        this._pasteTarget = modalRoot;
        if (modalRoot) modalRoot.addEventListener('paste', this._onModalPaste, { capture: true });
        if (attachInput) attachInput.addEventListener('change', () => {
            const files = Array.from(attachInput.files || []);
            files.forEach(f => pending.push(f));
            renderPreview();
        });
        if (f) f.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = (document.getElementById('addTitle').value || '').trim();
            if (!title) return;
            const content = document.getElementById('addContent').value || '';
            const due = document.getElementById('addDueDate').value || '';
            await this.addTask(title, content, due, pending);
            this.hideModal();
        });
    }
    openDayDetailByKey(key) {
        const list = this.tasks.filter(t => t.dueDate && (() => { const d = new Date(t.dueDate); const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; return k === key; })());
        const title = key;
        const items = list.map(t => {
            const dateStatus = this.getDateStatus(t.dueDate);
            const statusText = t.completed ? '已完成' : '进行中';
            return `
                <div class=\"border border-gray-200 rounded p-3 mb-2\">
                    <div class=\"text-sm font-medium text-gray-900\">${this.escapeHtml(t.title)}</div>
                    ${t.content ? `<div class=\"text-xs text-gray-700 mt-1\">${this.escapeHtml(t.content)}</div>` : ''}
                    <div class=\"text-xs text-gray-600 mt-1\">状态：${statusText}</div>
                    <div class=\"text-xs text-gray-600 mt-1\">截止：${this.formatDate(t.dueDate)}${dateStatus === 'overdue' ? '（已过期）' : dateStatus === 'due-today' ? '（今天到期）' : dateStatus === 'due-soon' ? '（即将到期）' : ''}</div>
                    <div class=\"mt-2 flex gap-2\">
                        <button class=\"px-2 py-1 rounded bg-blue-600 text-white text-xs\" onclick=\"taskManager.toggleTask(${t.id});\">切换完成</button>
                        <button class=\"px-2 py-1 rounded bg-red-600 text-white text-xs\" onclick=\"taskManager.deleteTask(${t.id});\">删除</button>
                    </div>
                </div>
            `;
        }).join('');
        const html = `
            <div class="text-lg font-semibold text-gray-900 mb-3">${title}</div>
            ${items || '<div class="text-sm text-gray-600">该日期暂无任务</div>'}
        `;
        this.showModal(html);
    }
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    showNotification(message, type = 'success') {
        const notification = document.getElementById('notification');
        const notificationText = document.getElementById('notificationText');
        notificationText.textContent = message;
        notification.classList.remove('hidden');
        if (type === 'error') {
            notification.querySelector('div').className = 'bg-red-500 text-white px-6 py-3 rounded-lg shadow-lg';
            notification.querySelector('i').className = 'fa fa-exclamation-circle mr-2';
        } else {
            notification.querySelector('div').className = 'bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg';
            notification.querySelector('i').className = 'fa fa-check-circle mr-2';
        }
        setTimeout(() => {
            notification.classList.add('hidden');
        }, 3000);
    }
    bindEvents() {
        const fab = document.getElementById('openAddTaskFab');
        if (fab) fab.addEventListener('click', () => this.openAddTaskModal());
        document.addEventListener('keydown', (e) => {
            if ((e.key === 'n' || e.key === 'N') && !document.getElementById('taskModal')?.classList.contains('hidden')) return;
            if (e.key === 'n' || e.key === 'N') this.openAddTaskModal();
        });
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.setFilter(btn.dataset.filter);
            });
        });
        document.querySelectorAll('.date-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.setDateFilter(btn.dataset.dateFilter);
            });
        });
        document.querySelectorAll('.view-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.setViewMode(btn.dataset.view);
            });
        });
        const prevBtn = document.getElementById('prevMonthBtn');
        const nextBtn = document.getElementById('nextMonthBtn');
        const todayBtn = document.getElementById('todayMonthBtn');
        if (prevBtn) prevBtn.addEventListener('click', () => this.prevMonth());
        if (nextBtn) nextBtn.addEventListener('click', () => this.nextMonth());
        if (todayBtn) todayBtn.addEventListener('click', () => this.toToday());
    }
}

const taskManager = new TaskManager();
window.taskManager = taskManager;

document.addEventListener('DOMContentLoaded', () => {
    document.body.classList.add('fade-in');
    const dueInput = document.getElementById('dueDate');
    if (dueInput) {
        dueInput.value = getTodayDateString();
    }
    updateStorageUsage();
    const modalClose = document.getElementById('taskModalClose');
    if (modalClose) modalClose.addEventListener('click', () => taskManager.hideModal());
    const modal = document.getElementById('taskModal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target.id === 'taskModal') taskManager.hideModal(); });
    const fab = document.getElementById('openAddTaskFab');
    if (fab) fab.addEventListener('click', () => taskManager.openAddTaskModal());
    const theme = getPreferredTheme();
    applyTheme(theme);
    const themeSelect = document.getElementById('themeSelect');
    if (themeSelect) {
        themeSelect.value = theme;
        themeSelect.addEventListener('change', () => {
            const t = themeSelect.value;
            localStorage.setItem('theme', t);
            applyTheme(t);
        });
    }
});
