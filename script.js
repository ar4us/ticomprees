const { FFmpeg } = FFmpegWASM;
const { toBlobURL, fetchFile } = FFmpegUtil;

let ffmpeg = null;
let currentFile = null;
let selectedQuality = 'medium';
let selectedScale = 1.0;
let muteAudio = false;

const qualityProfiles = {
    high: { crf: 23, preset: 'fast' },
    medium: { crf: 30, preset: 'superfast' },
    low: { crf: 40, preset: 'ultrafast' }
};

// UI Elements
const steps = {
    upload: document.getElementById('step-upload'),
    settings: document.getElementById('step-settings'),
    processing: document.getElementById('step-processing'),
    result: document.getElementById('step-result')
};

const qOptions = document.querySelectorAll('.q-option');
const scaleSlider = document.getElementById('scale-slider');
const scaleValueDisp = document.getElementById('scale-value');
const muteCheckbox = document.getElementById('mute-audio');
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const progressFill = document.getElementById('progress-fill');
const procPercentage = document.getElementById('proc-percentage');
const ffmpegStatus = document.getElementById('ffmpeg-status');
const frameCount = document.getElementById('frame-count');
const procFileName = document.getElementById('proc-file-name');

// Step Navigation
function showStep(stepName) {
    Object.values(steps).forEach(el => el.classList.remove('active'));
    steps[stepName].classList.add('active');
}

// UI Event Listeners
qOptions.forEach(opt => {
    opt.addEventListener('click', () => {
        qOptions.forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        selectedQuality = opt.dataset.quality;
    });
});

scaleSlider.addEventListener('input', (e) => {
    selectedScale = parseFloat(e.target.value);
    scaleValueDisp.textContent = Math.round(selectedScale * 100) + '%';
});

muteCheckbox.addEventListener('change', (e) => {
    muteAudio = e.target.checked;
});

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFileSelect(e.dataTransfer.files[0]);
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleFileSelect(e.target.files[0]);
});

function handleFileSelect(file) {
    if (!file.type.startsWith('video/')) {
        alert('Please select a valid video file.');
        return;
    }
    currentFile = file;
    document.getElementById('setting-file-name').textContent = file.name;
    document.getElementById('setting-file-size').textContent = formatBytes(file.size);
    showStep('settings');
    initFFmpeg(); // Pre-load
}

// FFmpeg Core
async function initFFmpeg() {
    if (ffmpeg) return;
    try {
        ffmpeg = new FFmpeg();
        ffmpeg.on('log', ({ message }) => {
            console.log(message);
            if (message.includes('abort(OOM)') || message.includes('out of memory')) {
                alert('FFmpeg ran out of memory. Try a lower resolution or quality.');
                window.location.reload();
            }
            if (message.includes('frame=')) {
                const frameMatch = message.match(/frame=\s*(\d+)/);
                if (frameMatch) frameCount.textContent = `Frame: ${frameMatch[1]}`;
                ffmpegStatus.textContent = 'Encoding...';
            }
        });
        
        ffmpeg.on('progress', ({ progress }) => {
            const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
            progressFill.style.width = `${pct}%`;
            procPercentage.textContent = `${pct}%`;
        });

        await ffmpeg.load({
            coreURL: '/lib/ffmpeg-core.js',
            wasmURL: '/lib/ffmpeg-core.wasm',
            workerURL: '/lib/ffmpeg-core.worker.js'
        });
    } catch (err) {
        console.error('FFmpeg Load Error:', err);
    }
}

async function startCompression() {
    if (!currentFile) return;
    showStep('processing');
    procFileName.textContent = currentFile.name;
    ffmpegStatus.textContent = 'Preparing files...';
    
    try {
        await initFFmpeg();
        
        const { crf, preset } = qualityProfiles[selectedQuality];
        const inputName = 'input_video';
        const outputName = 'output.mp4';
        
        await ffmpeg.writeFile(inputName, await fetchFile(currentFile));
        
        // Command Construction
        let args = ['-i', inputName];
        
        // Scale Filter
        if (selectedScale < 1.0) {
            args.push('-vf', `scale=iw*${selectedScale}:ih*${selectedScale}`);
        }
        
        // Video Params
        args.push('-c:v', 'libx264', '-crf', crf.toString(), '-preset', preset, '-tag:v', 'avc1');
        
        // Audio Params
        if (muteAudio) {
            args.push('-an');
        } else {
            args.push('-c:a', 'aac', '-b:a', '128k');
        }
        
        // Web Optimization
        args.push('-movflags', 'faststart', '-y', outputName);
        
        await ffmpeg.exec(args);
        
        const data = await ffmpeg.readFile(outputName);
        const compressedBlob = new Blob([data.buffer], { type: 'video/mp4' });
        
        showResult(compressedBlob);
        
        // Cleanup
        await ffmpeg.deleteFile(inputName);
        await ffmpeg.deleteFile(outputName);
    } catch (error) {
        console.error('Compression Error:', error);
        alert('An error occurred during compression. Please try again.');
        showStep('upload');
    }
}

function showResult(blob) {
    const oldSize = currentFile.size;
    const newSize = blob.size;
    const saved = ((oldSize - newSize) / oldSize * 100).toFixed(1);
    
    document.getElementById('res-old-size').textContent = formatBytes(oldSize);
    document.getElementById('res-new-size').textContent = formatBytes(newSize);
    document.getElementById('res-saved').textContent = `${saved}%`;
    
    const downloadBtn = document.getElementById('btn-download');
    const url = URL.createObjectURL(blob);
    downloadBtn.href = url;
    downloadBtn.download = `compressed_${currentFile.name}`;
    
    showStep('result');
}

// Utilities
function formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Global Actions
document.getElementById('btn-start').addEventListener('click', startCompression);
document.getElementById('btn-cancel').addEventListener('click', () => {
    currentFile = null;
    showStep('upload');
});
document.getElementById('btn-compress-another').addEventListener('click', () => {
    currentFile = null;
    showStep('upload');
});
