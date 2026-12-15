/* Shaping document behaviour: the technical toggle, the table of contents, the goal
   character count, the copy button, and opening every technical note before the page is
   printed.
   Loaded by shaping/<project-title>/index.html as ../assets/document.js — in the head and
   without defer, so the technical state is settled before the first paint. */

;(() => {
  const root = document.documentElement
  const GOAL_LIMIT = 4000
  const STORAGE_KEY = 'shaping-document-technical'

  const readStored = () => {
    try {
      return localStorage.getItem(STORAGE_KEY)
    } catch {
      return null
    }
  }

  const remember = (state) => {
    try {
      localStorage.setItem(STORAGE_KEY, state)
    } catch {}
    try {
      const url = new URL(location.href)
      if (state === 'on') url.searchParams.delete('technical')
      else url.searchParams.set('technical', 'off')
      history.replaceState(null, '', url)
    } catch {}
  }

  const requested = new URLSearchParams(location.search).get('technical')

  root.classList.add('js')
  root.dataset.technical =
    requested === 'off' || (!requested && readStored() === 'off') ? 'off' : 'on'

  const wireToggle = () => {
    const toggle = document.querySelector('[data-technical-toggle]')
    if (!toggle) return
    const reflect = () => toggle.setAttribute('aria-checked', String(root.dataset.technical === 'on'))
    reflect()
    toggle.addEventListener('click', () => {
      root.dataset.technical = root.dataset.technical === 'on' ? 'off' : 'on'
      reflect()
      remember(root.dataset.technical)
    })
  }

  const CONTENTS_LABELS = { pt: 'Sumário', en: 'Contents' }

  const slugify = (text) =>
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')

  const wireContents = () => {
    const headings = Array.from(document.querySelectorAll('.part h2, .part > h3, .part > h4'))
    if (headings.length < 2) return

    const label = CONTENTS_LABELS[root.lang.slice(0, 2)] || CONTENTS_LABELS.en
    const taken = new Set(Array.from(document.querySelectorAll('[id]'), (element) => element.id))
    const targets = new Map()

    const list = document.createElement('ol')
    list.className = 'contents-list'
    const branches = []

    for (const heading of headings) {
      const section = heading.closest('.part')
      const target = heading.tagName === 'H2' && section.id ? section : heading
      if (!target.id) {
        const base = slugify(heading.textContent) || 'section'
        let candidate = base
        for (let suffix = 2; taken.has(candidate); suffix++) candidate = `${base}-${suffix}`
        target.id = candidate
        taken.add(candidate)
      }
      targets.set(heading, target)

      const item = document.createElement('li')
      const link = document.createElement('a')
      link.href = `#${target.id}`
      link.textContent = heading.textContent.trim()
      item.append(link)

      const depth = Number(heading.tagName[1]) - 2
      if (depth === 0) {
        item.className = 'contents-part'
        if (section.classList.contains('technical-section')) item.classList.add('technical-section')
      }
      branches.length = depth + 1
      const parent = branches.slice(0, depth).findLast(Boolean) || list
      parent.append(item)
      const branch = document.createElement('ol')
      item.append(branch)
      branches[depth] = branch
    }

    const sidebar = document.createElement('nav')
    sidebar.className = 'contents contents-sidebar'
    sidebar.setAttribute('aria-label', label)
    const title = document.createElement('p')
    title.className = 'contents-title'
    title.textContent = label
    sidebar.append(title, list)

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'contents-toggle'
    toggle.setAttribute('aria-expanded', 'false')
    toggle.setAttribute('aria-controls', 'contents-menu')
    toggle.innerHTML = '<span class="contents-toggle-icon" aria-hidden="true"></span>'
    toggle.append(label)

    const menu = document.createElement('nav')
    menu.className = 'contents contents-menu'
    menu.id = 'contents-menu'
    menu.hidden = true
    menu.setAttribute('aria-label', label)
    menu.append(list.cloneNode(true))

    const bar = document.querySelector('.doc-bar-inner')
    if (bar) bar.prepend(toggle)
    document.querySelector('.doc-bar')?.append(menu)
    document.body.append(sidebar)

    const setMenu = (open) => {
      menu.hidden = !open
      toggle.setAttribute('aria-expanded', String(open))
    }
    toggle.addEventListener('click', () => setMenu(menu.hidden))
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) setMenu(false)
    })
    addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        setMenu(false)
        toggle.focus()
      }
    })
    addEventListener('click', (event) => {
      if (!menu.hidden && !menu.contains(event.target) && !toggle.contains(event.target)) setMenu(false)
    })

    const allLinks = (heading) =>
      document.querySelectorAll(`.contents a[href="#${CSS.escape(targets.get(heading).id)}"]`)

    let current = null
    const markCurrent = () => {
      const visible = headings.filter((heading) => heading.offsetParent !== null)
      const line = innerHeight * 0.25
      let next = visible[0]
      for (const heading of visible) {
        if (heading.getBoundingClientRect().top <= line) next = heading
        else break
      }
      if (next === current) return
      if (current) for (const link of allLinks(current)) link.removeAttribute('aria-current')
      current = next
      for (const link of allLinks(current)) link.setAttribute('aria-current', 'location')
      const sidebarLink = sidebar.querySelector('[aria-current]')
      if (sidebarLink) {
        const box = sidebar.getBoundingClientRect()
        const linkBox = sidebarLink.getBoundingClientRect()
        if (linkBox.top < box.top) sidebar.scrollTop -= box.top - linkBox.top
        else if (linkBox.bottom > box.bottom) sidebar.scrollTop += linkBox.bottom - box.bottom
      }
    }

    let scheduled = false
    const schedule = () => {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(() => {
        scheduled = false
        markCurrent()
      })
    }
    addEventListener('scroll', schedule, { passive: true })
    addEventListener('resize', schedule)
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['data-technical'] })
    markCurrent()
  }

  const wireGoal = () => {
    const goal = document.querySelector('[data-goal]')
    if (!goal) return

    const text = goal.querySelector('[data-goal-text]')
    const count = goal.querySelector('[data-goal-count]')
    const fill = goal.querySelector('[data-goal-meter-fill]')
    const copy = goal.querySelector('[data-goal-copy]')
    const number = (value) => value.toLocaleString('en-US')
    const goalText = () => text.innerText.replace(/\r\n/g, '\n').trim()

    const render = () => {
      const length = goalText().length
      const over = length - GOAL_LIMIT
      goal.classList.toggle('is-over', over > 0)
      count.textContent =
        over > 0
          ? `${number(length)} / ${number(GOAL_LIMIT)} characters — ${number(over)} over`
          : `${number(length)} / ${number(GOAL_LIMIT)} characters`
      fill.style.width = `${Math.min(100, (length / GOAL_LIMIT) * 100)}%`
    }

    render()

    if (!copy) return

    let restore
    const flash = (label) => {
      clearTimeout(restore)
      copy.textContent = label
      restore = setTimeout(() => {
        copy.textContent = 'Copy'
      }, 1600)
    }

    const copyByCommand = (value) => {
      const field = document.createElement('textarea')
      field.value = value
      field.setAttribute('readonly', '')
      field.style.position = 'fixed'
      field.style.top = '0'
      field.style.opacity = '0'
      document.body.append(field)
      field.select()
      const copied = document.execCommand('copy')
      field.remove()
      return copied
    }

    copy.addEventListener('click', () => {
      const value = goalText()
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(
          () => flash('Copied'),
          () => flash(copyByCommand(value) ? 'Copied' : 'Copy failed')
        )
        return
      }
      flash(copyByCommand(value) ? 'Copied' : 'Copy failed')
    })
  }

  const wirePrinting = () => {
    const notes = () => Array.from(document.querySelectorAll('details.technical'))

    addEventListener('beforeprint', () => {
      for (const note of notes()) {
        if (note.open) continue
        note.dataset.openedForPrint = 'true'
        note.open = true
      }
    })

    addEventListener('afterprint', () => {
      for (const note of notes()) {
        if (!note.dataset.openedForPrint) continue
        delete note.dataset.openedForPrint
        note.open = false
      }
    })
  }

  const start = () => {
    wireToggle()
    wireContents()
    wireGoal()
    wirePrinting()
  }

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start)
  else start()
})()
