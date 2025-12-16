## 1. 架构设计

```mermaid
graph TD
    A[用户浏览器] --> B[React Frontend Application]
    B --> C[IndexedDB v3 Storage]
    B --> D[Service Worker]
    B --> E[Image Compression Service]
    
    subgraph "前端层"
        B
        E
    end
    
    subgraph "本地存储层"
        C
        D
    end
```

## 2. 技术描述

- 前端：React@18 + tailwindcss@3 + vite
- 初始化工具：vite-init
- 后端：无（纯前端应用）
- 存储：IndexedDB v3 + Service Worker
- 图片处理：Canvas API + Web Workers
- 截图功能：html2canvas + Screen Capture API

## 3. 路由定义

| 路由 | 用途 |
|-------|---------|
| / | 主页，显示任务列表和所有功能 |
| /offline | 离线页面，当无网络连接时显示 |

## 4. IndexedDB v3 架构设计

### 4.1 数据库结构

```mermaid
erDiagram
    TASKS ||--o{ ATTACHMENTS : contains
    TASKS ||--o{ STATISTICS : generates
    
    TASKS {
        string id PK
        string title
        string description
        boolean completed
        datetime dueDate
        datetime createdAt
        datetime updatedAt
        array tags
        string priority
    }
    
    ATTACHMENTS {
        string id PK
        string taskId FK
        string fileName
        string fileType
        blob compressedData
        blob originalData
        number fileSize
        datetime uploadedAt
    }
    
    STATISTICS {
        string id PK
        date date
        number totalTasks
        number completedTasks
        number pendingTasks
        json categoryBreakdown
    }
```

### 4.2 IndexedDB v3 API 实现

#### 数据库初始化
```javascript
// 数据库配置
const DB_CONFIG = {
  name: 'TodoApp_v3',
  version: 3,
  stores: {
    tasks: {
      keyPath: 'id',
      indexes: ['completed', 'dueDate', 'createdAt', 'priority'],
      autoIncrement: false
    },
    attachments: {
      keyPath: 'id',
      indexes: ['taskId', 'fileType', 'uploadedAt'],
      autoIncrement: false
    },
    statistics: {
      keyPath: 'id',
      indexes: ['date'],
      autoIncrement: false
    }
  }
};

// 数据库连接管理
class IndexedDBManager {
  constructor() {
    this.db = null;
    this.dbName = DB_CONFIG.name;
    this.version = DB_CONFIG.version;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(this.db);
      };
      
      request.onupgradeneeded = (event) => {
        this.db = event.target.result;
        this.createObjectStores();
      };
    });
  }

  createObjectStores() {
    // 创建任务表
    if (!this.db.objectStoreNames.contains('tasks')) {
      const taskStore = this.db.createObjectStore('tasks', { 
        keyPath: 'id',
        autoIncrement: false 
      });
      taskStore.createIndex('completed', 'completed', { unique: false });
      taskStore.createIndex('dueDate', 'dueDate', { unique: false });
      taskStore.createIndex('createdAt', 'createdAt', { unique: false });
      taskStore.createIndex('priority', 'priority', { unique: false });
    }

    // 创建附件表
    if (!this.db.objectStoreNames.contains('attachments')) {
      const attachmentStore = this.db.createObjectStore('attachments', { 
        keyPath: 'id',
        autoIncrement: false 
      });
      attachmentStore.createIndex('taskId', 'taskId', { unique: false });
      attachmentStore.createIndex('fileType', 'fileType', { unique: false });
      attachmentStore.createIndex('uploadedAt', 'uploadedAt', { unique: false });
    }

    // 创建统计表
    if (!this.db.objectStoreNames.contains('statistics')) {
      const statsStore = this.db.createObjectStore('statistics', { 
        keyPath: 'id',
        autoIncrement: false 
      });
      statsStore.createIndex('date', 'date', { unique: true });
    }
  }
}
```

#### 任务数据操作
```javascript
class TaskRepository {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  // 添加任务
  async addTask(task) {
    const transaction = this.dbManager.db.transaction(['tasks'], 'readwrite');
    const store = transaction.objectStore('tasks');
    
    const taskData = {
      id: generateUUID(),
      title: task.title,
      description: task.description || '',
      completed: false,
      dueDate: task.dueDate || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      tags: task.tags || [],
      priority: task.priority || 'medium'
    };

    return new Promise((resolve, reject) => {
      const request = store.add(taskData);
      request.onsuccess = () => resolve(taskData);
      request.onerror = () => reject(request.error);
    });
  }

  // 更新任务
  async updateTask(id, updates) {
    const transaction = this.dbManager.db.transaction(['tasks'], 'readwrite');
    const store = transaction.objectStore('tasks');
    
    const request = store.get(id);
    
    return new Promise((resolve, reject) => {
      request.onsuccess = () => {
        const task = request.result;
        if (task) {
          const updatedTask = {
            ...task,
            ...updates,
            updatedAt: new Date().toISOString()
          };
          
          const updateRequest = store.put(updatedTask);
          updateRequest.onsuccess = () => resolve(updatedTask);
          updateRequest.onerror = () => reject(updateRequest.error);
        } else {
          reject(new Error('Task not found'));
        }
      };
      request.onerror = () => reject(request.error);
    });
  }

  // 获取所有任务
  async getAllTasks(filter = {}) {
    const transaction = this.dbManager.db.transaction(['tasks'], 'readonly');
    const store = transaction.objectStore('tasks');
    
    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        let tasks = request.result;
        
        // 应用过滤器
        if (filter.completed !== undefined) {
          tasks = tasks.filter(task => task.completed === filter.completed);
        }
        if (filter.priority) {
          tasks = tasks.filter(task => task.priority === filter.priority);
        }
        
        resolve(tasks);
      };
      request.onerror = () => reject(request.error);
    });
  }

  // 删除任务（级联删除附件）
  async deleteTask(id) {
    const transaction = this.dbManager.db.transaction(['tasks', 'attachments'], 'readwrite');
    const taskStore = transaction.objectStore('tasks');
    const attachmentStore = transaction.objectStore('attachments');
    
    return new Promise((resolve, reject) => {
      // 先删除相关附件
      const attachmentIndex = attachmentStore.index('taskId');
      const attachmentRequest = attachmentIndex.getAll(id);
      
      attachmentRequest.onsuccess = () => {
        const attachments = attachmentRequest.result;
        const deletePromises = attachments.map(attachment => {
          return new Promise((resolveDelete) => {
            const deleteRequest = attachmentStore.delete(attachment.id);
            deleteRequest.onsuccess = () => resolveDelete();
          });
        });
        
        Promise.all(deletePromises).then(() => {
          // 删除任务
          const deleteTaskRequest = taskStore.delete(id);
          deleteTaskRequest.onsuccess = () => resolve();
          deleteTaskRequest.onerror = () => reject(deleteTaskRequest.error);
        });
      };
      
      attachmentRequest.onerror = () => reject(attachmentRequest.error);
    });
  }
}
```

#### 附件管理
```javascript
class AttachmentRepository {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  // 添加附件（自动压缩）
  async addAttachment(taskId, file) {
    const transaction = this.dbManager.db.transaction(['attachments'], 'readwrite');
    const store = transaction.objectStore('attachments');
    
    // 压缩图片
    const compressedData = await this.compressImage(file);
    
    const attachmentData = {
      id: generateUUID(),
      taskId: taskId,
      fileName: file.name,
      fileType: file.type,
      compressedData: compressedData,
      originalData: file,
      fileSize: compressedData.size || file.size,
      uploadedAt: new Date().toISOString()
    };

    return new Promise((resolve, reject) => {
      const request = store.add(attachmentData);
      request.onsuccess = () => resolve(attachmentData);
      request.onerror = () => reject(request.error);
    });
  }

  // 图片压缩算法
  async compressImage(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          
          // 计算压缩尺寸
          const maxWidth = 1920;
          const maxHeight = 1080;
          let { width, height } = img;
          
          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width *= ratio;
            height *= ratio;
          }
          
          canvas.width = width;
          canvas.height = height;
          
          // 绘制压缩图片
          ctx.drawImage(img, 0, 0, width, height);
          
          // 转换为blob，质量0.9
          canvas.toBlob((blob) => {
            resolve(blob);
          }, file.type, 0.9);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // 获取任务附件
  async getAttachmentsByTaskId(taskId) {
    const transaction = this.dbManager.db.transaction(['attachments'], 'readonly');
    const store = transaction.objectStore('attachments');
    const index = store.index('taskId');
    
    return new Promise((resolve, reject) => {
      const request = index.getAll(taskId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // 删除附件
  async deleteAttachment(id) {
    const transaction = this.dbManager.db.transaction(['attachments'], 'readwrite');
    const store = transaction.objectStore('attachments');
    
    return new Promise((resolve, reject) => {
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}
```

#### 统计数据操作
```javascript
class StatisticsRepository {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  // 更新统计数据
  async updateStatistics() {
    const transaction = this.dbManager.db.transaction(['tasks', 'statistics'], 'readwrite');
    const taskStore = transaction.objectStore('tasks');
    const statsStore = transaction.objectStore('statistics');
    
    return new Promise((resolve, reject) => {
      const today = new Date().toISOString().split('T')[0];
      
      // 获取所有任务
      const taskRequest = taskStore.getAll();
      taskRequest.onsuccess = () => {
        const tasks = taskRequest.result;
        const totalTasks = tasks.length;
        const completedTasks = tasks.filter(task => task.completed).length;
        const pendingTasks = totalTasks - completedTasks;
        
        // 分类统计
        const categoryBreakdown = {};
        tasks.forEach(task => {
          task.tags.forEach(tag => {
            categoryBreakdown[tag] = (categoryBreakdown[tag] || 0) + 1;
          });
        });
        
        const statsData = {
          id: today,
          date: today,
          totalTasks: totalTasks,
          completedTasks: completedTasks,
          pendingTasks: pendingTasks,
          categoryBreakdown: categoryBreakdown
        };
        
        // 更新或插入统计数据
        const putRequest = statsStore.put(statsData);
        putRequest.onsuccess = () => resolve(statsData);
        putRequest.onerror = () => reject(putRequest.error);
      };
      
      taskRequest.onerror = () => reject(taskRequest.error);
    });
  }

  // 获取统计数据
  async getStatistics(dateRange = 7) {
    const transaction = this.dbManager.db.transaction(['statistics'], 'readonly');
    const store = transaction.objectStore('statistics');
    
    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const allStats = request.result;
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - dateRange);
        
        const filteredStats = allStats.filter(stat => {
          const statDate = new Date(stat.date);
          return statDate >= startDate && statDate <= endDate;
        });
        
        resolve(filteredStats.sort((a, b) => new Date(a.date) - new Date(b.date)));
      };
      request.onerror = () => reject(request.error);
    });
  }
}
```

### 4.3 服务层集成

```javascript
// 统一数据服务层
class DataService {
  constructor() {
    this.dbManager = new IndexedDBManager();
    this.taskRepo = null;
    this.attachmentRepo = null;
    this.statsRepo = null;
  }

  async initialize() {
    await this.dbManager.init();
    this.taskRepo = new TaskRepository(this.dbManager);
    this.attachmentRepo = new AttachmentRepository(this.dbManager);
    this.statsRepo = new StatisticsRepository(this.dbManager);
  }

  // 任务相关方法
  async addTask(taskData) {
    const task = await this.taskRepo.addTask(taskData);
    await this.statsRepo.updateStatistics();
    return task;
  }

  async updateTask(id, updates) {
    const task = await this.taskRepo.updateTask(id, updates);
    await this.statsRepo.updateStatistics();
    return task;
  }

  async deleteTask(id) {
    await this.taskRepo.deleteTask(id);
    await this.statsRepo.updateStatistics();
  }

  async getTasks(filter) {
    return await this.taskRepo.getAllTasks(filter);
  }

  // 附件相关方法
  async addAttachment(taskId, file) {
    return await this.attachmentRepo.addAttachment(taskId, file);
  }

  async getAttachments(taskId) {
    return await this.attachmentRepo.getAttachmentsByTaskId(taskId);
  }

  async deleteAttachment(id) {
    return await this.attachmentRepo.deleteAttachment(id);
  }

  // 统计相关方法
  async getStatistics(dateRange) {
    return await this.statsRepo.getStatistics(dateRange);
  }
}

// 导出单例实例
export const dataService = new DataService();
```

## 5. 图片压缩服务

### 5.1 Web Worker 实现

```javascript
// imageCompression.worker.js
self.addEventListener('message', async (event) => {
  const { file, quality, maxWidth, maxHeight } = event.data;
  
  try {
    const compressed = await compressImage(file, quality, maxWidth, maxHeight);
    self.postMessage({ success: true, data: compressed });
  } catch (error) {
    self.postMessage({ success: false, error: error.message });
  }
});

async function compressImage(file, quality = 0.9, maxWidth = 1920, maxHeight = 1080) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = new OffscreenCanvas(img.width, img.height);
        const ctx = canvas.getContext('2d');
        
        // 计算压缩尺寸
        let { width, height } = img;
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width *= ratio;
          height *= ratio;
        }
        
        canvas.width = width;
        canvas.height = height;
        
        // 绘制压缩图片
        ctx.drawImage(img, 0, 0, width, height);
        
        // 转换为blob
        canvas.convertToBlob({ type: file.type, quality: quality })
          .then(resolve)
          .catch(reject);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
```

### 5.2 压缩服务封装

```javascript
class ImageCompressionService {
  constructor() {
    this.worker = null;
    this.initializeWorker();
  }

  initializeWorker() {
    this.worker = new Worker('/workers/imageCompression.worker.js');
  }

  async compressImage(file, options = {}) {
    const {
      quality = 0.9,
      maxWidth = 1920,
      maxHeight = 1080,
      format = 'auto'
    } = options;

    return new Promise((resolve, reject) => {
      this.worker.onmessage = (event) => {
        if (event.data.success) {
          resolve(event.data.data);
        } else {
          reject(new Error(event.data.error));
        }
      };

      this.worker.postMessage({
        file,
        quality,
        maxWidth,
        maxHeight,
        format
      });
    });
  }

  // 批量压缩
  async compressImages(files, options = {}) {
    const promises = files.map(file => this.compressImage(file, options));
    return Promise.all(promises);
  }

  // 获取压缩统计
  getCompressionStats(originalSize, compressedSize) {
    const ratio = ((originalSize - compressedSize) / originalSize * 100).toFixed(2);
    return {
      originalSize,
      compressedSize,
      compressionRatio: ratio,
      savedSpace: originalSize - compressedSize
    };
  }
}

export const imageCompressionService = new ImageCompressionService();
```

## 6. 截图功能实现

### 6.1 屏幕截图API

```javascript
class ScreenshotService {
  constructor() {
    this.mediaStream = null;
  }

  // 获取屏幕截图
  async captureScreen() {
    try {
      this.mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { mediaSource: 'screen' },
        audio: false
      });

      const video = document.createElement('video');
      video.srcObject = this.mediaStream;
      video.play();

      return new Promise((resolve) => {
        video.onloadedmetadata = () => {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0);
          
          // 停止媒体流
          this.mediaStream.getTracks().forEach(track => track.stop());
          
          // 转换为blob
          canvas.toBlob((blob) => {
            resolve({
              blob,
              width: canvas.width,
              height: canvas.height,
              type: 'image/png'
            });
          }, 'image/png');
        };
      });
    } catch (error) {
      console.error('屏幕截图失败:', error);
      throw error;
    }
  }

  // 区域截图
  async captureRegion(element) {
    try {
      const canvas = await html2canvas(element, {
        backgroundColor: null,
        scale: 2, // 高DPI支持
        useCORS: true,
        allowTaint: true
      });

      return new Promise((resolve) => {
        canvas.toBlob((blob) => {
          resolve({
            blob,
            width: canvas.width,
            height: canvas.height,
            type: 'image/png'
          });
        }, 'image/png');
      });
    } catch (error) {
      console.error('区域截图失败:', error);
      throw error;
    }
  }

  // 截图编辑
  async editScreenshot(screenshotBlob) {
    // 这里可以集成更复杂的截图编辑功能
    // 如添加箭头、文字、马赛克等
    return screenshotBlob;
  }
}

export const screenshotService = new ScreenshotService();
```

## 7. Service Worker 配置

```javascript
// service-worker.js
const CACHE_NAME = 'todo-app-v3';
const urlsToCache = [
  '/',
  '/index.html',
  '/app.js',
  '/styles.css',
  '/workers/imageCompression.worker.js'
];

// 安装事件
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
  );
});

// 激活事件
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
});

// 请求拦截
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request)
      .then((response) => {
        // 缓存命中直接返回
        if (response) {
          return response;
        }
        
        // 克隆请求
        const fetchRequest = event.request.clone();
        
        return fetch(fetchRequest).then((response) => {
          // 检查响应有效性
          if (!response || response.status !== 200 || response.type !== 'basic') {
            return response;
          }
          
          // 克隆响应
          const responseToCache = response.clone();
          
          caches.open(CACHE_NAME)
            .then((cache) => {
              cache.put(event.request, responseToCache);
            });
          
          return response;
        });
      })
  );
});

// 后台同步
self.addEventListener('sync', (event) => {
  if (event.tag === 'update-statistics') {
    event.waitUntil(updateStatistics());
  }
});

async function updateStatistics() {
  // 后台更新统计数据
  const db = await openDB('TodoApp_v3', 3);
  // ... 统计更新逻辑
}
```

## 8. 性能优化策略

### 8.1 数据库性能优化
- 使用索引加速查询
- 分页加载大量数据
- 批量操作减少事务开销
- 定期清理过期数据

### 8.2 图片处理优化
- Web Worker 异步处理
- 缓存压缩结果
- 渐进式加载
- 响应式图片尺寸

### 8.3 内存管理
- 及时释放大对象
- 使用对象池复用资源
- 监控内存使用情况
- 实现虚拟滚动