// 全局变量
let currentImageData = null;
let currentMimeType = null;

// 默认示例图片（base64编码）

// Gemini API 提示词
const PROMPT = `你是一个专业的建筑图纸分析助手。请仔细分析这张建筑平面图，提取以下详细信息：

1. 项目整体信息：
   - 总宽度（毫米）
   - 总进深（毫米）
   - 估算建筑面积（平方米）
   - 户型布局描述

2. 每个房间的详细信息：
   - 房间ID（格式：R01, R02...）
   - 中文名称
   - 英文名称
   - 轴线宽度（毫米）
   - 轴线进深（毫米）
   - 面积（平方米）
   - 位置描述

3. 墙体信息：
   - 标准墙体厚度（毫米）
   - 隔墙厚度（毫米）

要求：
- 仔细识别图纸上的所有尺寸标注和文字
- 准确提取每个房间的轴线尺寸和面积
- 如果某些信息未标注，请填写"未标注"
- 房间名称要准确识别（如：主卧室、次卧室、书房、客厅、餐厅、厨房、卫生间、阳台等）
- 位置描述使用方位词（如：Top Left, Center Right, Bottom Center等）

请严格按照以下JSON格式返回结果，不要包含任何其他文字或markdown标记：
{
  "project_info": {
    "total_width_mm": 总宽度数值,
    "total_depth_mm": 总进深数值,
    "estimated_gross_area_sqm": 估算建筑面积数值,
    "layout_type": "户型描述（如：3 Bedrooms, 2 Living Rooms, 1 Kitchen, 1 Bathroom）"
  },
  "rooms": [
    {
      "id": "房间ID（R01, R02...）",
      "name_cn": "中文名称",
      "name_en": "英文名称",
      "width_axis_mm": 轴线宽度数值,
      "depth_axis_mm": 轴线进深数值,
      "area_sqm": 面积数值,
      "location": "位置描述"
    }
  ],
  "walls": {
    "standard_thickness_mm": 标准墙体厚度数值,
    "partition_thickness_mm": 隔墙厚度数值
  }
}`;

// DOM 元素
const apiKeyInput = document.getElementById('apiKey');
const saveApiKeyBtn = document.getElementById('saveApiKey');
const apiKeyStatus = document.getElementById('apiKeyStatus');
const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const uploadBtn = document.getElementById('uploadBtn');
const useDefaultImageBtn = document.getElementById('useDefaultImage');
const imagePreviewContainer = document.getElementById('imagePreviewContainer');
const imagePreview = document.getElementById('imagePreview');
const analyzeBtn = document.getElementById('analyzeBtn');
const loading = document.getElementById('loading');
const errorDiv = document.getElementById('error');
const resultsSection = document.getElementById('resultsSection');

// ========== API Key 管理 ==========
function saveApiKey(key) {
    localStorage.setItem('gemini_api_key', key);
}

function getApiKey() {
    return localStorage.getItem('gemini_api_key');
}

function showApiKeyStatus(message, isSuccess) {
    apiKeyStatus.textContent = message;
    apiKeyStatus.className = 'api-key-status ' + (isSuccess ? 'success' : 'error');
}

// 页面加载时检查是否已保存 API Key
window.addEventListener('DOMContentLoaded', () => {
    const savedKey = getApiKey();
    if (savedKey) {
        apiKeyInput.value = savedKey;
        showApiKeyStatus('API Key 已保存', true);
    }
});

// 保存 API Key
saveApiKeyBtn.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) {
        showApiKeyStatus('请输入 API Key', false);
        return;
    }
    saveApiKey(key);
    showApiKeyStatus('API Key 已保存', true);
});

// ========== 图片处理 ==========
async function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const base64 = reader.result.split(',')[1];
            resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function handleImageUpload(file) {
    if (!file.type.startsWith('image/')) {
        showError('请上传图片文件');
        return;
    }

    currentMimeType = file.type;
    const reader = new FileReader();
    reader.onload = async (e) => {
        imagePreview.src = e.target.result;
        imagePreviewContainer.style.display = 'block';
        currentImageData = await fileToBase64(file);
        analyzeBtn.disabled = false;
        hideError();
    };
    reader.readAsDataURL(file);
}

// 点击上传按钮
uploadBtn.addEventListener('click', () => {
    fileInput.click();
});

// 文件选择
fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        handleImageUpload(file);
    }
});

// 拖拽上传
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file) {
        handleImageUpload(file);
    }
});

// 使用默认图片
useDefaultImageBtn.addEventListener('click', async () => {
    try {
        // 直接使用嵌入的 base64 数据
        currentImageData = DEFAULT_IMAGE_BASE64;
        currentMimeType = 'image/png';

        // 显示图片预览
        imagePreview.src = 'data:image/png;base64,' + DEFAULT_IMAGE_BASE64;
        imagePreviewContainer.style.display = 'block';

        // 启用分析按钮
        analyzeBtn.disabled = false;
        hideError();
    } catch (error) {
        showError('加载默认图片失败：' + error.message);
    }
});

// ========== Gemini API 调用（非流式，增加超时处理） ==========
async function analyzeImage(imageBase64, mimeType) {
    const apiKey = getApiKey();
    if (!apiKey) {
        throw new Error('请先设置API Key');
    }

    console.log('开始发送请求...');

    // 创建一个 AbortController 用于超时控制
    // Pro 模型需要更长的处理时间，设置为 10 分钟
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 600000); // 10分钟超时

    try {
        const response = await fetch(
            `https://chatapi.zjt66.top/v1beta/models/gemini-3-pro-preview:generateContent`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [
                            { text: PROMPT },
                            {
                                inlineData: {
                                    mimeType: mimeType,
                                    data: imageBase64
                                },
                                mediaResolution: {
                                    level: "media_resolution_high"
                                }
                            }
                        ]
                    }]
                }),
                signal: controller.signal
            }
        );

        clearTimeout(timeoutId);
        console.log('收到响应，状态码:', response.status);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(`API请求失败 (${response.status}): ${errorData.error?.message || response.statusText}`);
        }

        const result = await response.json();
        console.log('响应解析成功');
        return result;

    } catch (error) {
        clearTimeout(timeoutId);
        if (error.name === 'AbortError') {
            throw new Error('请求超时（超过3分钟），请稍后重试');
        }
        throw error;
    }
}

// ========== 结果解析 ==========
function parseGeminiResponse(response) {
    const text = response.candidates[0].content.parts[0].text;

    let jsonText = text.trim();
    if (jsonText.startsWith('```json')) {
        jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
    } else if (jsonText.startsWith('```')) {
        jsonText = jsonText.replace(/```\n?/g, '');
    }

    return JSON.parse(jsonText);
}

// ========== 结果展示 ==========
function displayResults(data) {
    // 显示项目整体信息
    document.getElementById('totalWidth').textContent = data.project_info.total_width_mm + ' mm';
    document.getElementById('totalDepth').textContent = data.project_info.total_depth_mm + ' mm';
    document.getElementById('grossArea').textContent = data.project_info.estimated_gross_area_sqm + ' ㎡';
    document.getElementById('layoutType').textContent = data.project_info.layout_type;

    // 显示墙体信息
    document.getElementById('standardWall').textContent = data.walls.standard_thickness_mm + ' mm';
    document.getElementById('partitionWall').textContent = data.walls.partition_thickness_mm + ' mm';

    // 生成房间详情表格
    const tbody = document.getElementById('roomsTableBody');
    tbody.innerHTML = '';
    data.rooms.forEach((room) => {
        const row = tbody.insertRow();
        row.insertCell(0).textContent = room.id;
        row.insertCell(1).textContent = room.name_cn;
        row.insertCell(2).textContent = room.name_en;
        row.insertCell(3).textContent = room.width_axis_mm;
        row.insertCell(4).textContent = room.depth_axis_mm;
        row.insertCell(5).textContent = room.area_sqm;
        row.insertCell(6).textContent = room.location;
    });

    resultsSection.style.display = 'block';
}

// ========== 错误处理 ==========
function showError(message) {
    errorDiv.textContent = message;
    errorDiv.style.display = 'block';
}

function hideError() {
    errorDiv.style.display = 'none';
}

// ========== 分析按钮 ==========
analyzeBtn.addEventListener('click', async () => {
    if (!currentImageData) {
        showError('请先上传图片');
        return;
    }

    const apiKey = getApiKey();
    if (!apiKey) {
        showError('请先设置 API Key');
        return;
    }

    try {
        // 显示加载状态
        loading.style.display = 'block';
        hideError();
        resultsSection.style.display = 'none';
        analyzeBtn.disabled = true;

        // 调用 API
        const response = await analyzeImage(currentImageData, currentMimeType);

        // 解析结果
        const data = parseGeminiResponse(response);

        // 显示结果
        displayResults(data);

    } catch (error) {
        console.error('分析失败:', error);

        // 错误处理
        if (error.message.includes('API Key')) {
            showError('请先设置有效的 API Key');
        } else if (error.message.includes('403')) {
            showError('API Key 无效或已过期，请检查您的 API Key');
        } else if (error.message.includes('429')) {
            showError('API 调用次数超限，请稍后再试');
        } else if (error.message.includes('JSON')) {
            showError('解析结果失败，请重试');
        } else {
            showError('分析失败：' + error.message);
        }
    } finally {
        // 隐藏加载状态
        loading.style.display = 'none';
        analyzeBtn.disabled = false;
    }
});
