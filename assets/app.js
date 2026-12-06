let characters = [];
let isEditor = false;
let activeCategory = '';

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');

  const toggleTheme = document.createElement('button');
  toggleTheme.className = 'toggle';
  toggleTheme.innerText = '🎨 Přepnout režim';
  toggleTheme.onclick = () => document.body.classList.toggle('light');

  const switchMode = document.createElement('button');
  switchMode.className = 'toggle';
  switchMode.innerText = '🛠 Přepnout na správu';

  const search = document.createElement('input');
  search.placeholder = 'Hledat znak nebo název...';

  const catWrap = document.createElement('div');
  const output = document.createElement('div');
  
  const copyright = document.createElement('div');
  copyright.className = 'copyright';
  copyright.innerHTML = '© 2024 Tomáš Samek. Všechna práva vyhrazena.';

  root.append(toggleTheme, switchMode, search, catWrap, output, copyright);

  const load = () => {
    if (window.electronAPI?.loadCharacters) {
      console.log('[Znaky] Spouštím loadCharacters...');
      window.electronAPI.loadCharacters().then(data => {
        console.log('[Znaky] Načteno:', data);
        characters = data;
        render();
      });
    } else {
      fetch('characters.json')
        .then(res => res.json())
        .then(data => {
          characters = data;
          render();
        });
    }
  };

  function saveToDisk() {
    if (window.electronAPI?.saveCharacters) {
      window.electronAPI.saveCharacters(characters);
    }
  }

  function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
      const content = e.target.result;
      if (file.name.endsWith('.json')) {
        try {
          const imported = JSON.parse(content);
          if (Array.isArray(imported)) {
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
            characters = characters.concat(newChars);
            render();
            saveToDisk();
            alert(`Importováno ${newChars.length} znaků z JSON.`);
          }
        } catch {
          alert("Neplatný JSON soubor.");
        }
      } else if (file.name.endsWith('.csv')) {
        const rows = content.split('\n').map(r => r.trim()).filter(Boolean);
        const imported = [];
        for (let i = 1; i < rows.length; i++) {
          const [char, name, code, category] = rows[i].split(',');
          if (char && name && code && category) {
            imported.push({ char, name, code, category });
          }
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
        characters = characters.concat(newChars);
        render();
        saveToDisk();
        alert(`Importováno ${newChars.length} znaků z CSV.`);
      }
    };
    reader.readAsText(file);
  }

  const renderCategories = () => {
    catWrap.innerHTML = '';
    const all = document.createElement('button');
    all.innerText = 'Vše';
    all.className = 'cat';
    if (!activeCategory) all.classList.add('active');
    all.onclick = () => {
      activeCategory = '';
      render();
    };
    catWrap.appendChild(all);
    [...new Set(characters.map(c => c.category))].forEach(cat => {
      const b = document.createElement('button');
      b.innerText = cat;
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
    output.innerHTML = '';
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
        div.innerText = item.char;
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
    output.innerHTML = '';
    let editIndex = null;
    const title = document.createElement('h3');
    title.innerText = '🆕 Přidat nový znak';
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
    add.innerText = '➕ Přidat znak';
    add.type = 'submit';
    const deleteBtn = document.createElement('button');
    deleteBtn.innerText = '🗑️ Smazat';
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
      const data = Object.fromEntries(new FormData(form));
      data.altCodes = data.altCodes ? data.altCodes.split(',').map(s => s.trim()) : [];

      if (editIndex === null) {
        if (characters.some(c =>
          c.char === data.char &&
          c.name === data.name &&
          c.code === data.code
        )) {
          alert('Tento znak již existuje.');
          return;
        }
        characters.push(data);
      } else {
        characters[editIndex] = data;
        editIndex = null;
        title.innerText = '🆕 Přidat nový znak';
        add.innerText = '➕ Přidat znak';
        deleteBtn.style.display = 'none';
      }

      render();
      saveToDisk();
    };
    output.appendChild(form);

    const listBtn = document.createElement('button');
    listBtn.innerText = '📋 Zobrazit seznam';
    listBtn.style.marginTop = '1rem';

    const listGrid = document.createElement('div');
    listGrid.className = 'grid';
    listGrid.style.marginTop = '1rem';
    listGrid.style.display = 'none';

    listBtn.onclick = () => {
      const isVisible = listGrid.style.display === 'grid';
      listGrid.style.display = isVisible ? 'none' : 'grid';
      listBtn.innerText = isVisible ? '📋 Zobrazit seznam' : '📋 Skrýt seznam';
    };

    characters.forEach((c, i) => {
      const div = document.createElement('div');
      div.className = 'char';
      div.innerText = c.char;
      div.setAttribute('data-tooltip', `${c.name}\n${c.code}`);
      div.onclick = () => {
        editIndex = i;
        const item = characters[i];
        ['char','name','code','category'].forEach(field => {
          form.elements[field].value = item[field];
        });
        form.elements.altCodes.value = (item.altCodes || []).join(', ');
        title.innerText = '✏️ Úprava znaku';
        add.innerText = '💾 Uložit změny';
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
      catWrap.innerHTML = '';
      search.style.display = 'none';
      renderEditor();
      switchMode.innerText = '📄 Zpět na znaky';
    } else {
      search.style.display = 'block';
      renderCategories();
      renderView(search.value);
      switchMode.innerText = '🛠 Přepnout na správu';
    }
  };

  switchMode.onclick = () => {
    isEditor = !isEditor;
    render();
  };

  search.addEventListener('input', () => renderView(search.value));
  load();
});
