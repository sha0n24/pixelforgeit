// First paint: show a skeleton of the right page straight away (before app.js runs)
    (function () { try {
      var $ = function (i) { return document.getElementById(i); };
      if (sessionStorage.getItem('tok')) {
        var u = JSON.parse(sessionStorage.getItem('usr') || 'null');
        $('auth').hidden = true; $('app').hidden = false; $('wrap').hidden = true; $('pager').hidden = true;
        $('dash').hidden = false; $('dash').innerHTML = Sk.dashboard(!!u && u.Role === 'Manager');
      } else { $('authSk').innerHTML = Sk.auth(); }
    } catch (e) {} })();
