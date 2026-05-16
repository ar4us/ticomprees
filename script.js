const { FFmpeg } = FFmpegWASM;
const { toBlobURL, fetchFile } = FFmpegUtil;

let ffmpeg = null;
let currentFile = null;

// UI Elements
const steps = {
    upload: document.getElementById('step-upload'),
    settings: document.getElementById('step-settings'),
    processing: document.getElementById('step-processing'),
    result: document.getElementById('step-result')
};

function showStep(stepName) {
    Object.values(steps).forEach(el => el.classList.remove('active'));
    steps[stepName].classList.add('active');
}

// Step 1: Upload
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');

dropZone.addEventListener('click', () => fileInput.click());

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
    
    // Update Settings UI
    document.getElementById('setting-file-name').textContent = file.name;
    document.getElementById('setting-file-size').textContent = formatBytes(file.size);
    
    showStep('settings');
}

// Step 2: Settings
const btnCancel = document.getElementById('btn-cancel');
const btnStart = document.getElementById('btn-start');
const qualitySelect = document.getElementById('quality-select');

btnCancel.addEventListener('click', () => {
    currentFile = null;
    fileInput.value = '';
    showStep('upload');
});

btnStart.addEventListener('click', () => {
    startCompression();
});

// Step 3 & 4: Processing and Result
const progressFill = document.getElementById('progress-fill');
const procPercentage = document.getElementById('proc-percentage');
const procStatus = document.getElementById('proc-status');
const procFileName = document.getElementById('proc-file-name');

async function startCompression() {
    showStep('processing');
    procFileName.textContent = currentFile.name;
    progressFill.style.width = '0%';
    procPercentage.textContent = '0%';

    try {
        if (!crossOriginIsolated) {
            throw new Error("SharedArrayBuffer is not available. You must run the server with 'python serve.py' and open http://localhost:8080");
        }

        if (!ffmpeg) {
            ffmpeg = new FFmpeg();
            ffmpeg.on('progress', ({ progress, time }) => {
                const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
                progressFill.style.width = `${pct}%`;
                procPercentage.textContent = `${pct}%`;
                procStatus.textContent = `Compressing video...`;
            });
            
            ffmpeg.on('log', ({ message }) => {
                console.log(message);
                if (message.includes('Writing index')) procStatus.textContent = 'Finalizing file...';
            });

            procStatus.textContent = 'Loading FFmpeg Core...';
            
            await ffmpeg.load({
                coreURL: '/lib/ffmpeg-core.js',
                wasmURL: '/lib/ffmpeg-core.wasm',
                classWorkerURL: '/lib/814.ffmpeg.js'
            });
        }

        procStatus.textContent = 'Preparing video...';
        
        const qualityLabel = qualitySelect.value;
        let crfValue = '30';
        let presetValue = 'superfast';
        
        if (qualityLabel === 'low') {
            crfValue = '40';
            presetValue = 'ultrafast';
        } else if (qualityLabel === 'medium') {
            crfValue = '30';
            presetValue = 'superfast';
        } else if (qualityLabel === 'high') {
            crfValue = '23';
            presetValue = 'fast';
        }
        
        const inputName = 'input_video';
        const outputName = 'output_video.mp4';
        
        await ffmpeg.writeFile(inputName, await fetchFile(currentFile));
        
        await ffmpeg.exec([
            '-i', inputName,
            '-c:v', 'libx264',
            '-tag:v', 'avc1',
            '-movflags', 'faststart',
            '-crf', crfValue,
            '-preset', presetValue,
            '-c:a', 'aac',
            '-b:a', '128k',
            outputName
        ]);

        const data = await ffmpeg.readFile(outputName);
        const compressedBlob = new Blob([data.buffer], { type: 'video/mp4' });
        
        showResult(currentFile, compressedBlob);
    } catch (error) {
        console.error('Detailed Error:', error);
        const errMsg = error.message || (typeof error === 'string' ? error : JSON.stringify(error));
        procStatus.textContent = `Error: ${errMsg}`;
        procStatus.style.color = '#ef4444'; // Red error text
    }
}

function showResult(oldFile, newBlob) {
    showStep('result');

    const oldSize = oldFile.size;
    const newSize = newBlob.size;
    
    let saved = 0;
    if (oldSize > newSize) {
        saved = ((oldSize - newSize) / oldSize * 100).toFixed(1);
    }

    document.getElementById('res-old-size').textContent = formatBytes(oldSize);
    document.getElementById('res-new-size').textContent = formatBytes(newSize);
    document.getElementById('res-saved').textContent = `${saved}%`;

    const downloadBtn = document.getElementById('btn-download');
    const url = URL.createObjectURL(newBlob);
    downloadBtn.href = url;
    downloadBtn.download = `compressed_${oldFile.name}`;
}

document.getElementById('btn-compress-another').addEventListener('click', () => {
    currentFile = null;
    fileInput.value = '';
    showStep('upload');
});

function formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}
