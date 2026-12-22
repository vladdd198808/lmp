(function() {
    'use strict';

    // Local Backup patched: Android native URL import + synchronous file picker.

    // === БАЗОВІ НАЛАШТУВАННЯ ===
    var backup_keys =[
        'favorite', 'online_view', 'online_last_balanser', 
        'online_watched_last', 'torrents_view', 'torrents_filter_data'
    ];

    var fileNames = {
        plugins: 'lampa_plugins.json',
        data: 'lampa_history.json',
        tc: 'lampa_timecodes.json',
        backup: 'lampa_full_backup.json'
    };

    // === ГЛОБАЛЬНІ ФУНКЦІЇ ===
    function reloadApp(message) {
        Lampa.Noty.show(message + ' - Перезавантаження (3 сек)');
        setTimeout(function() { window.location.reload(); }, 3000);
    }

    function confirmAction(callback) {
        setTimeout(function() {
            Lampa.Select.show({
                title: Lampa.Lang.translate('sure') || 'Ви впевнені?', nomark: true,
                items:[ 
                    { title: Lampa.Lang.translate('confirm') || 'Підтвердити', action: true, selected: true }, 
                    { title: Lampa.Lang.translate('cancel') || 'Відміна' } 
                ],
                onSelect: function(a) { 
                    Lampa.Controller.toggle('settings_component'); 
                    if (a.action) callback(); 
                },
                onBack: function() { 
                    Lampa.Controller.toggle('settings_component'); 
                }
            });
        }, 150); 
    }

    // === НАДІЙНІ МЕРЕЖЕВІ ТА ФАЙЛОВІ ФУНКЦІЇ ===
    // Завантаження JSON. У Android APK використовуємо нативний HTTP-запит Lampa,
    // щоб не впиратися в CORS обмеження WebView. У звичайному браузері — XHR.
    function fetchNativeText(url, onSuccess, onError) {
        try {
            var request = new Lampa.Reguest();
            if (request && typeof request.native === 'function') {
                request.native(url, function(response) {
                    if (response && typeof response.responseText === 'string') response = response.responseText;
                    else if (response && typeof response.body === 'string') response = response.body;
                    else if (response && typeof response.data === 'string') response = response.data;
                    if (typeof response !== 'string') return onError('Відповідь не є текстом');
                    onSuccess(response);
                }, function(error) {
                    var detail = error && (error.responseText || error.message || error.statusText || error.status);
                    onError(detail || 'Помилка HTTP-запиту');
                }, false, { dataType: 'text', timeout: 90000 });
                return;
            }
        } catch(e) { onError(e.message || String(e)); return; }
        onError('Нативний запит Lampa недоступний');
    }

    function fetchJSON(url, onSuccess) {
        var isAndroid = false;
        try { isAndroid = !!(Lampa.Platform && typeof Lampa.Platform.is === 'function' && Lampa.Platform.is('android')); } catch(e) {}

        // For a large backup, enter the manifest URL. It points to small text chunks.
        if (isAndroid && typeof Lampa.Reguest === 'function' && /lampa_backup_manifest\\.json(?:\\?.*)?$/i.test(url)) {
            Lampa.Noty.show('Завантаження бекапу частинами...');
            fetchNativeText(url, function(manifestText) {
                var manifest;
                try { manifest = JSON.parse(manifestText); }
                catch(e) { return Lampa.Noty.show('Маніфест не є JSON: ' + manifestText.slice(0,100)); }
                if (!manifest || !Array.isArray(manifest.parts) || !manifest.parts.length) return Lampa.Noty.show('У маніфесті немає списку частин');
                var result = '';
                var index = 0;
                function nextPart() {
                    if (index >= manifest.parts.length) {
                        Lampa.Noty.show('Частини завантажено. Обробка JSON...');
                        onSuccess(result);
                        return;
                    }
                    var partUrl = manifest.parts[index];
                    Lampa.Noty.show('Завантаження частини ' + (index + 1) + '/' + manifest.parts.length);
                    fetchNativeText(partUrl, function(partText) {
                        result += partText;
                        index++;
                        nextPart();
                    }, function(error) {
                        Lampa.Noty.show('Не вдалося завантажити частину ' + (index + 1) + ': ' + error);
                    });
                }
                nextPart();
            }, function(error) {
                Lampa.Noty.show('Не вдалося завантажити маніфест: ' + error);
            });
            return;
        }

        if (isAndroid && typeof Lampa.Reguest === 'function') {
            fetchNativeText(url, onSuccess, function(error) {
                Lampa.Noty.show('Не вдалося завантажити бекап: ' + error);
            });
            return;
        }

        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.onreadystatechange = function() {
            if (xhr.readyState === 4) {
                if (xhr.status >= 200 && xhr.status < 300) onSuccess(xhr.responseText);
                else Lampa.Noty.show('Помилка мережі HTTP ' + xhr.status + '. Перевір посилання.');
            }
        };
        xhr.onerror = function() { Lampa.Noty.show('Помилка завантаження (CORS або файл недоступний)'); };
        xhr.send();
    }

    function downloadLocalFile(dataObj, filename) {
        try {
            var jsonStr = JSON.stringify(dataObj, null, 2);
            var blob = new Blob([jsonStr], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.style.display = 'none';
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(function() {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 3000);
            Lampa.Noty.show('Запит на збереження файлу...');
        } catch (e) {
            Lampa.Noty.show('Помилка формування файлу');
        }
    }

    function copyText(dataObj) {
        try {
            var text = JSON.stringify(dataObj, null, 2);
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(text).then(function() { Lampa.Noty.show('Скопійовано в буфер обміну!'); })
                .catch(function() { fallbackCopyText(text); });
            } else { fallbackCopyText(text); }
        } catch (e) { Lampa.Noty.show('Помилка форматування даних'); }
    }

    function fallbackCopyText(text) {
        var textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed"; textArea.style.top = "0"; textArea.style.left = "0"; textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus(); textArea.select();
        try {
            if (document.execCommand('copy')) Lampa.Noty.show('Скопійовано в буфер обміну!');
            else Lampa.Noty.show('Система забороняє копіювання');
        } catch (err) { Lampa.Noty.show('Помилка копіювання'); }
        document.body.removeChild(textArea);
    }

    function uploadLocalFile(callback) {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json,text/plain';
        // Не display:none: деякі Android WebView/Crosswalk не відкривають
        // системний вибір файлу для повністю прихованого input.
        input.style.position = 'fixed';
        input.style.left = '0';
        input.style.top = '0';
        input.style.width = '1px';
        input.style.height = '1px';
        input.style.opacity = '0';
        input.style.zIndex = '-1';

        function cleanup() {
            if (input && input.parentNode) input.parentNode.removeChild(input);
        }

        input.onchange = function(e) {
            var file = e.target.files && e.target.files[0];
            if (!file) { cleanup(); return; }
            var reader = new FileReader();
            reader.onload = function(evt) {
                cleanup();
                callback(evt.target.result);
            };
            reader.onerror = function() {
                cleanup();
                Lampa.Noty.show('Не вдалося прочитати вибраний файл');
            };
            reader.readAsText(file);
        };
        document.body.appendChild(input);

        // Викликаємо click синхронно, поки ще активна дія користувача в меню.
        // Попередні затримки 300 + 100 мс могли втрачати user activation Android.
        try {
            input.click();
        } catch (e) {
            cleanup();
            Lampa.Noty.show('Android не відкрив вибір файлу. Скористайся відновленням за URL.');
            return;
        }

        // При скасуванні вибору подія onchange може не прийти.
        setTimeout(cleanup, 120000);
    }

    // === ДАНІ ТА ЛОГІКА (100% СУМІСНІСТЬ) ===
    function getBackupModules() {
        return {
            plugins: {
                exportData: function() { try { return JSON.parse(localStorage.getItem('plugins') || '[]'); } catch(e) { return[]; } },
                importData: function(data) { localStorage.setItem('plugins', JSON.stringify(data)); reloadApp('Плагіни завантажено'); }
            },
            data: {
                exportData: function() {
                    var exportData = {};
                    backup_keys.forEach(function(k) { exportData[k] = Lampa.Storage.get(k); });
                    return exportData;
                },
                importData: function(data) {
                    for (var k in data) { if (backup_keys.indexOf(k) !== -1) { Lampa.Storage.set(k, data[k], true); } }
                    reloadApp('Історію та Обране застосовано');
                }
            },
            tc: {
                getStorageKey: function() { return (typeof Lampa.Timeline.filename === 'function') ? Lampa.Timeline.filename() : 'file_view'; },
                exportData: function() { return Lampa.Storage.get(this.getStorageKey(), {}); },
                importData: function(data) {
                    var local = Lampa.Storage.get(this.getStorageKey(), {});
                    for (var hash in data) { if (data[hash] && data[hash].percent !== undefined) { local[hash] = data[hash]; } }
                    Lampa.Storage.set(this.getStorageKey(), local, true); 
                    reloadApp('Таймкоди імпортовано');
                }
            },
            backup: {
                exportData: function() {
                    var backupData = {};
                    for (var i = 0; i < localStorage.length; i++) {
                        var k = localStorage.key(i); backupData[k] = localStorage.getItem(k);
                    }
                    return backupData;
                },
                importData: function(data) {
                    var keysCount = 0;
                    for (var i in data) { try { localStorage.setItem(i, data[i]); keysCount++; } catch (err) {} }
                    reloadApp('Повний бекап відновлено (' + keysCount + ' ключів)');
                }
            }
        };
    }

    // === ОБРОБКА ДІЙ ===
    function processImport(data, moduleKey) {
        var parsed = data;
        if (typeof data === 'string') {
            var source = data.replace(/^\uFEFF/, '').trim();
            try {
                parsed = JSON.parse(source);
                // Handle a JSON document that was encoded as a JSON string once.
                if (typeof parsed === 'string') parsed = JSON.parse(parsed.replace(/^\uFEFF/, '').trim());
            }
            catch (e) {
                var preview = source.slice(0, 140).replace(/[\r\n\t]+/g, ' ');
                console.log('Local Backup: response is not JSON', { length: source.length, preview: preview, error: e.message });
                return Lampa.Noty.show('Отримано не JSON (' + source.length + ' симв.): ' + (preview || '[порожня відповідь]'));
            }
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return Lampa.Noty.show('JSON прочитано, але це не об’єкт бекапу. Тип: ' + (parsed === null ? 'null' : typeof parsed));
        }
        confirmAction(function() {
            var modules = getBackupModules();
            modules[moduleKey].importData(parsed);
        });
    }

    function handleAction(action, moduleKey) {
        var modules = getBackupModules();
        var dataObj = modules[moduleKey].exportData();
        
        if (action === 'exp_file') {
            downloadLocalFile(dataObj, fileNames[moduleKey]);
        } 
        else if (action === 'exp_copy') {
            copyText(dataObj);
        } 
        else if (action === 'imp_file') {
            uploadLocalFile(function(data) { processImport(data, moduleKey); });
        } 
        else if (action === 'imp_url') {
            Lampa.Input.edit({
                title: 'Вставте посилання на файл (JSON/TXT)', value: '', free: true, nosave: true
            }, function(new_value) {
                if (new_value && new_value.trim().length > 5) {
                    Lampa.Noty.show('Завантаження...');
                    fetchJSON(new_value.trim(), function(data) { processImport(data, moduleKey); });
                }
            });
        } 
        else if (action === 'imp_text') {
            Lampa.Input.edit({
                title: 'Вставте скопійований текст JSON', value: '', free: true, nosave: true
            }, function(new_value) {
                if (new_value && new_value.trim().length > 5) { processImport(new_value.trim(), moduleKey); }
            });
        }
    }

    function openSubMenu(moduleKey, titleText) {
        var items =[
            { title: '💾 Зберегти: У файл', id: 'exp_file' },
            { title: '📋 Зберегти: Скопіювати текст', id: 'exp_copy' },
            { title: '📂 Відновити: З файлу', id: 'imp_file' },
            { title: '🌐 Відновити: За посиланням (URL)', id: 'imp_url' },
            { title: '📝 Відновити: Вставивши текст', id: 'imp_text' }
        ];

        Lampa.Select.show({
            title: titleText,
            items: items,
            onSelect: function(a) {
                Lampa.Controller.toggle('settings_component');
                // Для file input важливо не втратити user activation таймером.
                if (a.id === 'imp_file') handleAction(a.id, moduleKey);
                else setTimeout(function() { handleAction(a.id, moduleKey); }, 300);
            },
            onBack: function() { Lampa.Controller.toggle('settings_component'); }
        });
    }

    // === ІНІЦІАЛІЗАЦІЯ ===
    function initPlugin() {
        window.lampa_local_backup_plugin = true;

        Lampa.SettingsApi.addComponent({
            component: 'local_backup_menu',
            icon: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>',
            name: 'Локальний Бекап'
        });

        var options =[
            { name: '🧩 Плагіни', key: 'plugins', title: 'Плагіни' },
            { name: '⭐ Обране / Історія', key: 'data', title: 'Обране та Історія' },
            { name: '⏱ Таймкоди', key: 'tc', title: 'Таймкоди' },
            { name: '📦 Повний Бекап (Усі налаштування)', key: 'backup', title: 'Повний Бекап' }
        ];

        options.forEach(function(opt) {
            Lampa.SettingsApi.addParam({
                component: 'local_backup_menu', param: { type: 'button' }, field: { name: opt.name },
                onChange: function() { openSubMenu(opt.key, opt.title); }
            });
        });
    }

    var checkTimer = setInterval(function() {
        if (window.Lampa && window.Lampa.SettingsApi && window.Lampa.Storage && window.Lampa.Timeline && window.Lampa.Input) {
            clearInterval(checkTimer);
            if (!window.lampa_local_backup_plugin) initPlugin();
        }
    }, 500);

})();
