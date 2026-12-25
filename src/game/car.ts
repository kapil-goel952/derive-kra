export type CarView = 'rear' | 'front';

function roundedRect(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number
): void {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
}

function drawWheel(context: CanvasRenderingContext2D, x: number, y: number): void {
    roundedRect(context, x, y, 32, 91, 13);
    context.fillStyle = '#111719';
    context.fill();

    context.save();
    context.beginPath();
    context.roundRect(x + 5, y + 8, 22, 75, 9);
    context.clip();
    context.strokeStyle = '#394247';
    context.lineWidth = 2;

    for (let lineY = y + 12; lineY < y + 88; lineY += 11) {
        context.beginPath();
        context.moveTo(x + 3, lineY);
        context.lineTo(x + 29, lineY + 5);
        context.stroke();
    }

    context.restore();
}

function drawRear(context: CanvasRenderingContext2D): void {
    const bodyGradient = context.createLinearGradient(0, -100, 0, 100);
    bodyGradient.addColorStop(0, '#24e1df');
    bodyGradient.addColorStop(0.48, '#0dbdc2');
    bodyGradient.addColorStop(1, '#078c9b');

    drawWheel(context, -112, -4);
    drawWheel(context, 80, -4);

    // Main rear body and rounded fenders.
    context.beginPath();
    context.moveTo(-67, -105);
    context.quadraticCurveTo(-83, -101, -91, -75);
    context.lineTo(-104, 27);
    context.quadraticCurveTo(-108, 64, -79, 76);
    context.quadraticCurveTo(0, 91, 79, 76);
    context.quadraticCurveTo(108, 64, 104, 27);
    context.lineTo(91, -75);
    context.quadraticCurveTo(83, -101, 67, -105);
    context.closePath();
    context.fillStyle = bodyGradient;
    context.fill();

    // Rear glass.
    context.beginPath();
    context.moveTo(-59, -100);
    context.quadraticCurveTo(-49, -113, -30, -115);
    context.lineTo(30, -115);
    context.quadraticCurveTo(49, -113, 59, -100);
    context.lineTo(70, -38);
    context.quadraticCurveTo(0, -25, -70, -38);
    context.closePath();
    context.fillStyle = '#172b35';
    context.fill();
    context.strokeStyle = '#86f2eb';
    context.lineWidth = 4;
    context.stroke();

    // Subtle rear-window defroster lines.
    context.save();
    context.beginPath();
    context.moveTo(-60, -95);
    context.lineTo(60, -95);
    context.lineTo(68, -40);
    context.lineTo(-68, -40);
    context.closePath();
    context.clip();
    context.strokeStyle = '#607982';
    context.lineWidth = 1.5;
    for (let y = -91; y <= -44; y += 9) {
        context.beginPath();
        context.moveTo(-68, y);
        context.lineTo(68, y);
        context.stroke();
    }
    context.restore();

    // Trunk panel and plate.
    context.beginPath();
    context.moveTo(-75, -28);
    context.quadraticCurveTo(0, -17, 75, -28);
    context.lineTo(81, 29);
    context.quadraticCurveTo(0, 43, -81, 29);
    context.closePath();
    context.fillStyle = '#0ab4bd';
    context.fill();

    roundedRect(context, -27, 4, 54, 19, 5);
    context.fillStyle = '#d7e8e3';
    context.fill();
    roundedRect(context, -19, 9, 38, 9, 2);
    context.fillStyle = '#53656a';
    context.fill();

    // Tail lights.
    for (const side of [-1, 1]) {
        context.beginPath();
        context.ellipse(side * 76, 32, 12, 15, 0, 0, Math.PI * 2);
        context.fillStyle = '#f7f4e8';
        context.fill();
        context.beginPath();
        context.ellipse(side * 76, 31, 8, 11, 0, 0, Math.PI * 2);
        context.fillStyle = '#ed3850';
        context.fill();
    }

    // Lower bumper.
    context.beginPath();
    context.moveTo(-85, 57);
    context.quadraticCurveTo(0, 78, 85, 57);
    context.lineTo(77, 82);
    context.quadraticCurveTo(0, 98, -77, 82);
    context.closePath();
    context.fillStyle = '#d4e2dd';
    context.fill();

    // Exhaust tips.
    for (const x of [-42, -14, 14, 42]) {
        context.beginPath();
        context.ellipse(x, 87, 10, 12, 0, 0, Math.PI * 2);
        context.fillStyle = '#303a40';
        context.fill();
        context.beginPath();
        context.ellipse(x, 86, 6, 8, 0, 0, Math.PI * 2);
        context.fillStyle = '#89969a';
        context.fill();
    }

    // Body highlights.
    context.strokeStyle = '#9af8ed';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(-75, -66);
    context.quadraticCurveTo(-86, 2, -83, 48);
    context.moveTo(75, -66);
    context.quadraticCurveTo(86, 2, 83, 48);
    context.stroke();

    // Small roof spoiler.
    roundedRect(context, -62, -120, 124, 9, 4);
    context.fillStyle = '#087d89';
    context.fill();
}

function drawFront(context: CanvasRenderingContext2D): void {
    const bodyGradient = context.createLinearGradient(0, -112, 0, 95);
    bodyGradient.addColorStop(0, '#20dbd9');
    bodyGradient.addColorStop(0.55, '#0cb8bf');
    bodyGradient.addColorStop(1, '#087d8b');

    drawWheel(context, -112, -1);
    drawWheel(context, 80, -1);

    context.beginPath();
    context.moveTo(-68, -108);
    context.quadraticCurveTo(-86, -101, -94, -70);
    context.lineTo(-105, 28);
    context.quadraticCurveTo(-108, 67, -78, 79);
    context.quadraticCurveTo(0, 96, 78, 79);
    context.quadraticCurveTo(108, 67, 105, 28);
    context.lineTo(94, -70);
    context.quadraticCurveTo(86, -101, 68, -108);
    context.closePath();
    context.fillStyle = bodyGradient;
    context.fill();

    // Front windshield.
    context.beginPath();
    context.moveTo(-59, -101);
    context.quadraticCurveTo(-46, -118, -26, -119);
    context.lineTo(26, -119);
    context.quadraticCurveTo(46, -118, 59, -101);
    context.lineTo(73, -42);
    context.quadraticCurveTo(0, -30, -73, -42);
    context.closePath();
    context.fillStyle = '#172b35';
    context.fill();
    context.strokeStyle = '#91f3eb';
    context.lineWidth = 4;
    context.stroke();

    // Hood and grille.
    context.beginPath();
    context.moveTo(-78, -35);
    context.quadraticCurveTo(0, -20, 78, -35);
    context.lineTo(86, 35);
    context.quadraticCurveTo(0, 51, -86, 35);
    context.closePath();
    context.fillStyle = '#10c6ca';
    context.fill();

    roundedRect(context, -42, 15, 84, 23, 7);
    context.fillStyle = '#1e3038';
    context.fill();
    context.strokeStyle = '#75e6e1';
    context.lineWidth = 2;
    context.stroke();

    // Headlights.
    for (const side of [-1, 1]) {
        context.beginPath();
        context.ellipse(side * 76, -18, 16, 12, 0, 0, Math.PI * 2);
        context.fillStyle = '#fff2c7';
        context.fill();
        context.beginPath();
        context.ellipse(side * 76, -18, 9, 7, 0, 0, Math.PI * 2);
        context.fillStyle = '#ffffff';
        context.fill();
    }

    // Front bumper and lower intake.
    context.beginPath();
    context.moveTo(-88, 56);
    context.quadraticCurveTo(0, 78, 88, 56);
    context.lineTo(75, 86);
    context.quadraticCurveTo(0, 99, -75, 86);
    context.closePath();
    context.fillStyle = '#d4e2dd';
    context.fill();

    roundedRect(context, -30, 70, 60, 10, 4);
    context.fillStyle = '#26373c';
    context.fill();

    context.strokeStyle = '#9af8ed';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(-82, -66);
    context.lineTo(-87, 48);
    context.moveTo(82, -66);
    context.lineTo(87, 48);
    context.stroke();
}

export function drawPlayerCar(
    context: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    carWidth: number,
    view: CarView
): void {
    const scale = carWidth / 260;

    context.save();
    context.translate(centerX, centerY);
    context.scale(scale, scale);

    context.beginPath();
    context.ellipse(0, 57, 126, 35, 0, 0, Math.PI * 2);
    context.fillStyle = 'rgba(15, 20, 22, 0.32)';
    context.fill();

    if (view === 'rear') {
        drawRear(context);
    } else {
        drawFront(context);
    }

    context.restore();
}

export function drawCockpit(
    context: CanvasRenderingContext2D,
    width: number,
    height: number
): void {
    context.save();

    // Windscreen pillars.
    const pillarGradient = context.createLinearGradient(0, 0, 0, height);
    pillarGradient.addColorStop(0, '#101b22');
    pillarGradient.addColorStop(1, '#29343a');
    context.fillStyle = pillarGradient;
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(width * 0.12, 0);
    context.lineTo(width * 0.22, height * 0.78);
    context.lineTo(0, height * 0.9);
    context.closePath();
    context.fill();

    context.beginPath();
    context.moveTo(width, 0);
    context.lineTo(width * 0.88, 0);
    context.lineTo(width * 0.78, height * 0.78);
    context.lineTo(width, height * 0.9);
    context.closePath();
    context.fill();

    // Dashboard.
    const dashGradient = context.createLinearGradient(0, height * 0.76, 0, height);
    dashGradient.addColorStop(0, '#25333a');
    dashGradient.addColorStop(1, '#090f14');
    context.beginPath();
    context.moveTo(0, height * 0.84);
    context.quadraticCurveTo(width * 0.5, height * 0.71, width, height * 0.84);
    context.lineTo(width, height);
    context.lineTo(0, height);
    context.closePath();
    context.fillStyle = dashGradient;
    context.fill();

    // Teal hood.
    context.beginPath();
    context.moveTo(width * 0.28, height * 0.82);
    context.quadraticCurveTo(width * 0.5, height * 0.75, width * 0.72, height * 0.82);
    context.lineTo(width * 0.87, height * 0.9);
    context.lineTo(width * 0.13, height * 0.9);
    context.closePath();
    context.fillStyle = '#0cabb3';
    context.fill();

    // Steering wheel.
    const wheelX = width * 0.5;
    const wheelY = height * 0.94;
    const wheelRadius = Math.min(width * 0.13, 66);
    context.beginPath();
    context.arc(wheelX, wheelY, wheelRadius, 0, Math.PI * 2);
    context.strokeStyle = '#090f13';
    context.lineWidth = Math.max(10, wheelRadius * 0.2);
    context.stroke();
    context.beginPath();
    context.arc(wheelX, wheelY, wheelRadius * 0.68, 0, Math.PI * 2);
    context.strokeStyle = '#59666b';
    context.lineWidth = 4;
    context.stroke();

    context.restore();
}
