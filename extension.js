const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

function activate(context) {  // Команда вставки комментария
    let insertCommand = vscode.commands.registerCommand('quick-comment.insert', async function () {
        const editor = vscode.window.activeTextEditor;
        if (!editor) { 
            vscode.window.showErrorMessage('Откройте файл для вставки комментария');
            return; 
        }
        const templates = getTemplates();
        const templateNames = Object.keys(templates);
        
        if (templateNames.length === 0) {
            vscode.window.showInformationMessage('Нет шаблонов. Добавьте их через "Manage Comment Templates"');
            return;
        }
        const items = [
            ...templateNames.map(name => ({
                label: name,
                description: templates[name].substring(0, 30) + '...',
                detail: 'Нажмите для вставки'
            })),
            {
                label: '$(settings) Управление шаблонами',
                description: 'Добавить/удалить/редактировать шаблоны',
                detail: 'Открывает панель управления'
            }
        ];

        const selected = await vscode.window.showQuickPick(items, {
            placeHolder: 'Выберите шаблон комментария или управляйте шаблонами'
        });

        if (!selected) return;
        if (selected.label === '$(settings) Управление шаблонами') {
            vscode.commands.executeCommand('quick-comment.manage');
        } else if (templates[selected.label]) {
            await insertTemplate(editor, templates[selected.label]);
        }
    });
    let manageCommand = vscode.commands.registerCommand('quick-comment.manage', async function () {
        const templates = getTemplates();
        const templateNames = Object.keys(templates);
        const items = [
            {
                label: '$(add) Добавить новый шаблон',
                description: 'Создать новый шаблон комментария',
                detail: 'Будет запрошено имя и текст'
            },
            ...templateNames.map(name => ({
                label: name,
                description: templates[name].substring(0, 40) + '...',
                detail: 'Нажмите для редактирования или удаления'
            })),
            {
                label: '$(refresh) Сбросить к стандартным',
                description: 'Вернуть стандартные шаблоны',
                detail: 'Удалит все ваши изменения'
            }
        ];

        const selected = await vscode.window.showQuickPick(items, {
            placeHolder: 'Управление шаблонами комментариев'
        });

        if (!selected) return;
        if (selected.label === '$(add) Добавить новый шаблон') {
            await addNewTemplate();
        } else if (selected.label === '$(refresh) Сбросить к стандартным') {
            await resetToDefault();
        } else if (templateNames.includes(selected.label)) {
            await editTemplate(selected.label, templates[selected.label]);
        }
    });
    let addCommand = vscode.commands.registerCommand('quick-comment.add', function () {
        addNewTemplate();
    });

    context.subscriptions.push(insertCommand, manageCommand, addCommand);
}

async function insertTemplate(editor, template) { // Функция вставки шаблона
    const processed = template
        .replace(/\$\{DATE\}/g, new Date().toLocaleDateString())
        .replace(/\$\{TIME\}/g, new Date().toLocaleTimeString())
        .replace(/\$\{USER\}/g, require('os').userInfo().username)
        .replace(/\$\{CURSOR\}/g, '');

    const position = editor.selection.active;
    await editor.edit(editBuilder => {
        editBuilder.insert(position, processed);
    });
    const cursorIndex = template.indexOf('${CURSOR}');
    if (cursorIndex !== -1) {
        const lines = template.substring(0, cursorIndex).split('\n');
        const newLine = position.line + lines.length - 1;
        const newChar = lines.length === 1 
            ? position.character + cursorIndex 
            : lines[lines.length - 1].length;
        
        editor.selection = new vscode.Selection(
            new vscode.Position(newLine, newChar),
            new vscode.Position(newLine, newChar)
        );
    }
    vscode.window.showInformationMessage(`Шаблон вставлен!`);
}

function getTemplates() { // Получение шаблонов из настроек
    const config = vscode.workspace.getConfiguration('quickComment');
    return config.get('templates') || {};
}

async function saveTemplates(templates) { // Сохранение шаблонов
    const config = vscode.workspace.getConfiguration('quickComment');
    await config.update('templates', templates, vscode.ConfigurationTarget.Global);
}

async function addNewTemplate() { // Добавление нового шаблона
    const name = await vscode.window.showInputBox({
        placeHolder: 'Введите имя шаблона (например: REVIEW, NOTE, BUG)',
        prompt: 'Имя шаблона',
        validateInput: (value) => {
            if (!value || value.trim().length === 0) return 'Имя не может быть пустым';
            if (getTemplates()[value]) return 'Шаблон с таким именем уже существует';
            return null;
        }
    });
    if (!name) return;
    const text = await vscode.window.showInputBox({
        placeHolder: 'Введите текст шаблона. Используйте ${CURSOR} для позиции курсора',
        prompt: 'Текст шаблона',
        value: getDefaultTemplate(name),
        validateInput: (value) => {
            if (!value || value.trim().length === 0) return 'Текст не может быть пустым';
            return null;
        }
    });
    if (text) {
        const templates = getTemplates();
        templates[name] = text;
        await saveTemplates(templates);
        vscode.window.showInformationMessage(`Шаблон "${name}" добавлен!`);
    }
}

async function editTemplate(oldName, oldText) { // Редактирование шаблона
    const action = await vscode.window.showQuickPick([
        {
            label: '$(edit) Редактировать шаблон',
            description: 'Изменить имя и/или текст'
        },
        {
            label: '$(trash) Удалить шаблон',
            description: 'Полностью удалить этот шаблон'
        }
    ], {
        placeHolder: `Что сделать с шаблоном "${oldName}"?`
    });
    if (!action) return;
    if (action.label === '$(edit) Редактировать шаблон') {
        const newName = await vscode.window.showInputBox({
            placeHolder: 'Введите новое имя шаблона',
            value: oldName,
            prompt: 'Новое имя шаблона',
            validateInput: (value) => {
                if (!value || value.trim().length === 0) return 'Имя не может быть пустым';
                if (value !== oldName && getTemplates()[value]) return 'Шаблон с таким именем уже существует';
                return null;
            }
        });
        if (!newName) return;
        const newText = await vscode.window.showInputBox({
            placeHolder: 'Введите новый текст шаблона',
            value: oldText,
            prompt: 'Новый текст шаблона'
        });

        if (newText) {
            const templates = getTemplates();
            delete templates[oldName];
            templates[newName] = newText;
            await saveTemplates(templates);
            vscode.window.showInformationMessage(`Шаблон "${oldName}" обновлен!`);
        }
    } else if (action.label === '$(trash) Удалить шаблон') {
        const confirm = await vscode.window.showWarningMessage(
            `Удалить шаблон "${oldName}"?`,
            { modal: true },
            'Удалить'
        );
        if (confirm === 'Удалить') {
            const templates = getTemplates();
            delete templates[oldName];
            await saveTemplates(templates);
            vscode.window.showInformationMessage(`Шаблон "${oldName}" удален!`);
        }
    }
}

async function resetToDefault() { // Сброс к стандартным шаблонам
    const confirm = await vscode.window.showWarningMessage(
        'Сбросить все шаблоны к стандартным? Ваши изменения будут потеряны.',
        { modal: true },
        'Сбросить'
    );
    if (confirm === 'Сбросить') {
        const defaultTemplates = {
            "TODO": "// TODO: ${CURSOR}",
            "FIXME": "// FIXME: ${CURSOR}",
            "HEADER": "// Created by ${USER} on ${DATE}",
            "METHOD": "/**\n * ${CURSOR}\n */"
        };
        await saveTemplates(defaultTemplates);
        vscode.window.showInformationMessage('Шаблоны сброшены к стандартным!');
    }
}

function getDefaultTemplate(name) { // Генерация шаблона 
    const defaults = {
        'TODO': '// TODO: ${CURSOR}',
        'FIXME': '// FIXME: ${CURSOR}',
        'NOTE': '// NOTE: ${CURSOR}',
        'REVIEW': '// REVIEW: ${CURSOR}',
        'BUG': '// BUG: ${CURSOR}',
        'HACK': '// HACK: ${CURSOR}'
    };
    return defaults[name.toUpperCase()] || `// ${name}: ${CURSOR}`;
}
function deactivate() {}
module.exports = { activate, deactivate };