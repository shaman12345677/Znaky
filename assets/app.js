let characters = [];
let isEditor = false;
let activeCategory = '';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_IMPORT_ITEMS = 5000;
const ALLOWED_KEYS = new Set(['char', 'name', 'code', 'category', 'altCodes']);

function sanitizeImportedItem(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Neplatná položka #${index}.`);
  }
  for (const key of Object.keys(item)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`Nepovolený klíč "${key}" v položce #${index}.`);
    }
  }
  const char = String(item.char || '').trim();
  const name = String(item.name || '').trim();
  const code = String(item.code || '').trim();
  const category = String(item.category || '').trim();
  if (!char || !name || !code || !category) {
    throw new Error(`Položka #${index} má neúplná povinná pole.`);
  }
  if ([char, name, code, category].some((v) => v.length > 500)) {
    throw new Error(`Položka #${index} má příliš dlouhé pole.`);
  }
  const out = { char, name, code, category };
  if (item.altCodes !== undefined) {
    if (!Array.isArray(item.altCodes) || item.altCodes.length > 50) {
      throw new Error(`Položka #${index}: neplatné altCodes.`);
    }
    out.altCodes = item.altCodes.map((c) => String(c).trim()).filter(Boolean);
  }
  return out;
}

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');

  const toggleTheme = document.createElement('button');
  toggleTheme.className = 'toggle';
  toggleTheme.textContent = '🎨 Přepnout režim';
  toggleTheme.onclick = () => document.body.classList.toggle('light');

  const switchMode = document.createElement('button');
  switchMode.className = 'toggle';
  switchMode.textContent = '🛠 Přepnout na správu';

  const search = document.createElement('input');
  search.placeholder = 'Hledat znak nebo název...';

  const catWrap = document.createElement('div');
  const output = document.createElement('div');

  const copyright = document.createElement('div');
  copyright.className = 'copyright';
  copyright.textContent = '© 2024 Tomáš Samek. Všechna práva vyhrazena.';

  root.append(toggleTheme, switchMode, search, catWrap, output, copyright);

  const load = () => {
    if (window.electronAPI?.loadCharacters) {
      console.log('[Znaky] Spouštím loadCharacters...');
      window.electronAPI.loadCharacters().then(data => {
        console.log('[Znaky] Načteno:', data);
        characters = Array.isArray(data) ? data : [];
        render();
      });
    } else {
      fetch('characters.json')
        .then(res => res.json())
        .then(data => {
          characters = Array.isArray(data) ? data : [];
          render();
        });
    }
  };

  function saveToDisk() {
    if (window.electronAPI?.saveCharacters) {
      Promise.resolve(window.electronAPI.saveCharacters(characters)).then((result) => {
        if (result && result.ok === false) {
          alert(`Uložení selhalo: ${result.error || 'neplatná data'}`);
        }
      });
    }
  }

  function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      alert(`Soubor je příliš velký (max ${MAX_IMPORT_BYTES / 1024 / 1024} MiB).`);
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = function(e) {
      const content = e.target.result;
      if (typeof content !== 'string') {
        alert('Nepodařilo se načíst soubor jako text.');
        return;
      }
      try {
        let imported = [];
        if (file.name.endsWith('.json')) {
          const parsed = JSON.parse(content);
          if (!Array.isArray(parsed)) {
            alert('JSON musí obsahovat pole znaků.');
            return;
          }
          if (parsed.length > MAX_IMPORT_ITEMS) {
            alert(`Příliš mnoho položek (max ${MAX_IMPORT_ITEMS}).`);
            return;
          }
          imported = parsed.map((item, i) => sanitizeImportedItem(item, i));
        } else if (file.name.endsWith('.csv')) {
          const rows = content.split('\n').map(r => r.trim()).filter(Boolean);
          if (rows.length - 1 > MAX_IMPORT_ITEMS) {
            alert(`Příliš mnoho řádků (max ${MAX_IMPORT_ITEMS}).`);
            return;
          }
          for (let i = 1; i < rows.length; i++) {
            const parts = rows[i].split(',');
            if (parts.length < 4) continue;
            const [char, name, code, category] = parts.map((p) => p.trim());
            if (char && name && code && category) {
              imported.push(sanitizeImportedItem({ char, name, code, category }, i));
            }
          }
        } else {
          alert('Podporované formáty: .json a .csv');
          return;
        }

        const newChars = imported.filter(imp =>
          !characters.some(c =>
            c.char === imp.char &&
            c.name === imp.name &&
            c.code === imp.code
          )
        );
        if (newChars.length < imported.length) {
          alert(`${imported.length - newChars.length} znak(ů) bylo přeskočeno kvůli duplicitám.`);
        }
        if (characters.length + newChars.length > MAX_IMPORT_ITEMS) {
          alert(`Po importu by bylo více než ${MAX_IMPORT_ITEMS} znaků.`);
          return;
        }
        characters = characters.concat(newChars);
        render();
        saveToDisk();
        alert(`Importováno ${newChars.length} znaků.`);
      } catch (err) {
        alert(err.message || 'Import selhal.');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file);
  }

  const renderCategories = () => {
    while (catWrap.firstChild) catWrap.removeChild(catWrap.firstChild);
    const all = document.createElement('button');
    all.textContent = 'Vše';
    all.className = 'cat';
    if (!activeCategory) all.classList.add('active');
    all.onclick = () => {
      activeCategory = '';
      render();
    };
    catWrap.appendChild(all);
    [...new Set(characters.map(c => c.category))].forEach(cat => {
      const b = document.createElement('button');
      b.textContent = cat;
      b.className = 'cat';
      if (activeCategory === cat) b.classList.add('active');
      b.onclick = () => {
        activeCategory = cat;
        render();
      };
      catWrap.appendChild(b);
    });
  };

  const renderView = (query = '') => {
    while (output.firstChild) output.removeChild(output.firstChild);
    const grid = document.createElement('div');
    grid.className = 'grid';
    characters
      .filter(item =>
        (activeCategory === '' || item.category === activeCategory) &&
        (
          String(item.char).toLowerCase().includes(query.toLowerCase()) ||
          String(item.name).toLowerCase().includes(query.toLowerCase()) ||
          String(item.code).toLowerCase().includes(query.toLowerCase())
        )
      )
      .forEach(item => {
        const div = document.createElement('div');
        div.className = 'char';
        div.textContent = item.char;
        let tooltip = `${item.name}\n${item.code}`;
        if (Array.isArray(item.altCodes) && item.altCodes.length > 0) {
          tooltip += `\nAlternativy:\n${item.altCodes.join(', ')}`;
        }
        div.setAttribute('data-tooltip', tooltip);
        div.onclick = () => navigator.clipboard.writeText(item.char);
        grid.appendChild(div);
      });
    output.appendChild(grid);
  };

  const renderEditor = () => {
    while (output.firstChild) output.removeChild(output.firstChild);
    let editIndex = null;
    const title = document.createElement('h3');
    title.textContent = '🆕 Přidat nový znak';
    output.appendChild(title);

    if (!output.querySelector('input[type="file"]')) {
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.csv,.json';
      fileInput.style.margin = '0.5rem 0';
      fileInput.onchange = handleFileUpload;
      output.appendChild(fileInput);
    }

    const form = document.createElement('form');
    ['char','name','code','category'].forEach(field => {
      const input = document.createElement('input');
      input.name = field;
      input.placeholder = field;
      form.appendChild(input);
    });
    const altInput = document.createElement('input');
    altInput.name = 'altCodes';
    altInput.placeholder = 'alternativy (oddělené čárkami)';
    form.appendChild(altInput);
    const add = document.createElement('button');
    add.textContent = '➕ Přidat znak';
    add.type = 'submit';
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = '🗑️ Smazat';
    deleteBtn.type = 'button';
    deleteBtn.style.marginLeft = '1rem';
    deleteBtn.style.display = 'none';
    deleteBtn.onclick = () => {
      if (editIndex !== null && confirm('Opravdu chceš smazat tento znak?')) {
        characters.splice(editIndex, 1);
        saveToDisk();
        render();
      }
    };
    form.appendChild(add);
    form.appendChild(deleteBtn);
    form.onsubmit = e => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(form));
      try {
        const data = sanitizeImportedItem({
          char: raw.char,
          name: raw.name,
          code: raw.code,
          category: raw.category,
          altCodes: raw.altCodes
            ? String(raw.altCodes).split(',').map(s => s.trim()).filter(Boolean)
            : [],
        }, 0);

        if (editIndex === null) {
          if (characters.some(c =>
            c.char === data.char &&
            c.name === data.name &&
            c.code === data.code
          )) {
            alert('Tento znak již existuje.');
            return;
          }
          if (characters.length >= MAX_IMPORT_ITEMS) {
            alert(`Nelze přidat více než ${MAX_IMPORT_ITEMS} znaků.`);
            return;
          }
          characters.push(data);
        } else {
          characters[editIndex] = data;
          editIndex = null;
          title.textContent = '🆕 Přidat nový znak';
          add.textContent = '➕ Přidat znak';
          deleteBtn.style.display = 'none';
        }

        render();
        saveToDisk();
      } catch (err) {
        alert(err.message || 'Neplatná data.');
      }
    };
    output.appendChild(form);

    const listBtn = document.createElement('button');
    listBtn.textContent = '📋 Zobrazit seznam';
    listBtn.style.marginTop = '1rem';

    const listGrid = document.createElement('div');
    listGrid.className = 'grid';
    listGrid.style.marginTop = '1rem';
    listGrid.style.display = 'none';

    listBtn.onclick = () => {
      const isVisible = listGrid.style.display === 'grid';
      listGrid.style.display = isVisible ? 'none' : 'grid';
      listBtn.textContent = isVisible ? '📋 Zobrazit seznam' : '📋 Skrýt seznam';
    };

    characters.forEach((c, i) => {
      const div = document.createElement('div');
      div.className = 'char';
      div.textContent = c.char;
      div.setAttribute('data-tooltip', `${c.name}\n${c.code}`);
      div.onclick = () => {
        editIndex = i;
        const item = characters[i];
        ['char','name','code','category'].forEach(field => {
          form.elements[field].value = item[field];
        });
        form.elements.altCodes.value = (item.altCodes || []).join(', ');
        title.textContent = '✏️ Úprava znaku';
        add.textContent = '💾 Uložit změny';
        deleteBtn.style.display = 'inline-block';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };
      listGrid.appendChild(div);
    });

    output.appendChild(listBtn);
    output.appendChild(listGrid);
  };

  const render = () => {
    if (isEditor) {
      while (catWrap.firstChild) catWrap.removeChild(catWrap.firstChild);
      search.style.display = 'none';
      renderEditor();
      switchMode.textContent = '📄 Zpět na znaky';
    } else {
      search.style.display = 'block';
      renderCategories();
      renderView(search.value);
      switchMode.textContent = '🛠 Přepnout na správu';
    }
  };

  switchMode.onclick = () => {
    isEditor = !isEditor;
    render();
  };

  search.addEventListener('input', () => renderView(search.value));
  load();
});
